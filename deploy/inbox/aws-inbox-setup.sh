#!/bin/bash
# One-time AWS setup for the notnew daily finds inbox. Safe to re-run.
#
#   tools/aws-inbox-setup.sh
#
# Uses your AWS admin credentials (AWS_PROFILE, default "default") to:
#   1. create a private bucket notnew-inbox-<account id> in us-west-2
#   2. add GitHub's OIDC provider if it's missing
#   3. create role notnew-inbox-uploader for repo 2026notnew/notnew-inbox,
#      branch main only (either GitHub subject format): s3:PutObject on
#      inbox/*, s3:ListBucket on inbox/
#   4. let Minimalist read inbox/ (GetObject, ListBucket), using its existing
#      IAM user if it has one; otherwise a new user notnew-inbox-reader whose
#      key you paste into a hidden prompt
#   5. write ~/notnew-server/env/inbox.env for tools/pull-inbox.sh
# and prints the two GitHub repo variables on the last line.
# No secret is ever printed or logged.
set -euo pipefail

REGION=us-west-2
REPO=2026notnew/notnew-inbox
BRANCH=main
# GitHub sends the OIDC "sub" in one of two shapes, depending on the repo's
# OIDC subject settings: plain names, or names with their immutable ids
# (owner 294352919, repo 1495415604). Trust both, still main only.
SUB_PLAIN="repo:$REPO:ref:refs/heads/$BRANCH"
SUB_WITH_IDS="repo:2026notnew@294352919/notnew-inbox@1495415604:ref:refs/heads/$BRANCH"
ROLE=notnew-inbox-uploader
READER_USER=notnew-inbox-reader
READER_PROFILE_NEW=notnew-inbox
READER_PROFILE="${READER_PROFILE:-default}" # the ~/.aws profile Minimalist already uses
OIDC_HOST=token.actions.githubusercontent.com
# GitHub's published thumbprint; AWS no longer checks it for GitHub but older CLIs require one.
OIDC_THUMB=6938fd4d98bab03faadb97b34396831e3780aea1
ENVFILE="${NOTNEW_HOME:-$HOME/notnew-server}/env/inbox.env"

if command -v aws >/dev/null 2>&1; then
  AWS=(aws)
elif command -v uvx >/dev/null 2>&1; then
  AWS=(uvx --quiet --from awscli aws)
else
  echo "Needs the AWS CLI: brew install awscli" >&2
  exit 1
fi
aws_() { "${AWS[@]}" --region "$REGION" --output text "$@"; }
say() { printf '• %s\n' "$*" >&2; }

ACCOUNT="$(aws_ sts get-caller-identity --query Account)"
ADMIN_ARN="$(aws_ sts get-caller-identity --query Arn)"
BUCKET="notnew-inbox-$ACCOUNT"
say "AWS account $ACCOUNT, running as $ADMIN_ARN"

# ------------------------------------------------------------------ bucket
if aws_ s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  say "bucket $BUCKET already exists"
else
  aws_ s3api create-bucket --bucket "$BUCKET" \
    --create-bucket-configuration "LocationConstraint=$REGION" >/dev/null
  say "created bucket $BUCKET"
fi
aws_ s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
say "public access blocked on $BUCKET"

# --------------------------------------------------------------- OIDC + role
OIDC_ARN="arn:aws:iam::$ACCOUNT:oidc-provider/$OIDC_HOST"
if aws_ iam list-open-id-connect-providers --query 'OpenIDConnectProviderList[].Arn' |
  tr '\t' '\n' | grep -qx "$OIDC_ARN"; then
  say "GitHub OIDC provider already present"
else
  aws_ iam create-open-id-connect-provider --url "https://$OIDC_HOST" \
    --client-id-list sts.amazonaws.com --thumbprint-list "$OIDC_THUMB" >/dev/null
  say "added GitHub OIDC provider"
fi

TRUST=$(cat <<JSON
{"Version":"2012-10-17","Statement":[{"Effect":"Allow",
 "Principal":{"Federated":"$OIDC_ARN"},
 "Action":"sts:AssumeRoleWithWebIdentity",
 "Condition":{"StringEquals":{
   "$OIDC_HOST:aud":"sts.amazonaws.com",
   "$OIDC_HOST:sub":["$SUB_PLAIN","$SUB_WITH_IDS"]}}}]}
JSON
)
LIST_INBOX="{\"Effect\":\"Allow\",\"Action\":\"s3:ListBucket\",\"Resource\":\"arn:aws:s3:::$BUCKET\",\"Condition\":{\"StringLike\":{\"s3:prefix\":[\"inbox/\",\"inbox/*\"]}}}"
UPLOAD="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"s3:PutObject\",\"Resource\":\"arn:aws:s3:::$BUCKET/inbox/*\"},$LIST_INBOX]}"
READ="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"s3:GetObject\",\"Resource\":\"arn:aws:s3:::$BUCKET/inbox/*\"},$LIST_INBOX]}"

if aws_ iam get-role --role-name "$ROLE" >/dev/null 2>&1; then
  aws_ iam update-assume-role-policy --role-name "$ROLE" --policy-document "$TRUST"
  say "role $ROLE exists; trust policy refreshed"
else
  aws_ iam create-role --role-name "$ROLE" --assume-role-policy-document "$TRUST" \
    --description "GitHub $REPO ($BRANCH) uploads daily finds to $BUCKET/inbox/" >/dev/null
  say "created role $ROLE"
fi
aws_ iam put-role-policy --role-name "$ROLE" --policy-name notnew-inbox-upload --policy-document "$UPLOAD"
ROLE_ARN="$(aws_ iam get-role --role-name "$ROLE" --query Role.Arn)"

# --------------------------------------------------------- Minimalist reader
READER_ARN="$("${AWS[@]}" --profile "$READER_PROFILE" --output text sts get-caller-identity --query Arn 2>/dev/null || true)"
case "$READER_ARN" in
  arn:aws:iam::"$ACCOUNT":user/*)
    reader_user="${READER_ARN##*:user/}"
    reader_user="${reader_user##*/}"
    aws_ iam put-user-policy --user-name "$reader_user" --policy-name notnew-inbox-read --policy-document "$READ"
    say "Minimalist's existing IAM user $reader_user (profile $READER_PROFILE) can now read inbox/"
    use_profile="$READER_PROFILE"
    ;;
  *)
    if [[ -n $READER_ARN ]]; then
      say "profile $READER_PROFILE is $READER_ARN, not an IAM user in $ACCOUNT; using a dedicated reader user"
    else
      say "no working AWS profile '$READER_PROFILE' on this Mac; using a dedicated reader user"
    fi
    if ! aws_ iam get-user --user-name "$READER_USER" >/dev/null 2>&1; then
      aws_ iam create-user --user-name "$READER_USER" >/dev/null
      say "created IAM user $READER_USER"
    fi
    aws_ iam put-user-policy --user-name "$READER_USER" --policy-name notnew-inbox-read --policy-document "$READ"
    use_profile="$READER_PROFILE_NEW"
    if "${AWS[@]}" --profile "$use_profile" sts get-caller-identity >/dev/null 2>&1; then
      say "profile $use_profile already has a working key"
    else
      echo >&2
      echo "Make an access key for IAM user $READER_USER (AWS console > IAM > Users >" >&2
      echo "$READER_USER > Security credentials > Create access key > 'Application running" >&2
      echo "outside AWS'), then paste it below. Typing is hidden." >&2
      read -r -s -p "Access key ID: " key_id; echo >&2
      read -r -s -p "Secret access key: " key_secret; echo >&2
      if [[ -z $key_id || -z $key_secret ]]; then echo "Empty; nothing written." >&2; exit 1; fi
      creds="$HOME/.aws/credentials"
      mkdir -p "$HOME/.aws"; chmod 700 "$HOME/.aws"
      umask 077
      tmpc="$(mktemp "$HOME/.aws/.credentials.XXXXXX")"
      # Drop any old [notnew-inbox] section, keep everything else as it was.
      if [[ -f $creds ]]; then
        awk -v s="[$use_profile]" '/^\[/{skip=($0==s)} !skip' "$creds" >"$tmpc"
      fi
      printf '\n[%s]\naws_access_key_id = %s\naws_secret_access_key = %s\n' \
        "$use_profile" "$key_id" "$key_secret" >>"$tmpc"
      unset key_secret
      chmod 600 "$tmpc"
      mv -f "$tmpc" "$creds"
      say "saved the key as profile $use_profile in ~/.aws/credentials (mode 600)"
    fi
    ;;
esac

# Give a new policy a moment to apply, then prove the reader can list inbox/.
can_read=0
for _ in 1 2 3 4 5 6; do
  if "${AWS[@]}" --profile "$use_profile" --region "$REGION" s3api list-objects-v2 \
    --bucket "$BUCKET" --prefix inbox/ --max-keys 1 >/dev/null 2>&1; then
    can_read=1
    break
  fi
  sleep 5
done
if [[ $can_read == 1 ]]; then
  say "checked: profile $use_profile can list s3://$BUCKET/inbox/"
else
  say "WARNING: profile $use_profile still can't list s3://$BUCKET/inbox/ after 30s; re-run this script in a minute"
fi

mkdir -p "$(dirname "$ENVFILE")"
umask 077
printf 'INBOX_BUCKET=%s\nAWS_REGION=%s\nAWS_PROFILE=%s\n' "$BUCKET" "$REGION" "$use_profile" >"$ENVFILE"
chmod 600 "$ENVFILE"
say "wrote $ENVFILE"

echo "AWS_ROLE_ARN=$ROLE_ARN INBOX_BUCKET=$BUCKET"
