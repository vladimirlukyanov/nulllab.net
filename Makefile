.PHONY: cloud build clean sync watch html cdn-check

CURRENT_DIR := $(PWD)
SCSSLEON_DIR := ~/Developer/my/scssleon
CLOUDFRONT_ID := $(shell docker container run -it --rm -v ~/.aws:/root/.aws -v ${CURRENT_DIR}/cloud:/tf --workdir /tf hashicorp/terraform:latest output -raw cloudfront_id)
CACHE_CONTROL := 31536000

include .env

# Reinstall the local astro-kompressor and astro-linkhound (see compose.yaml) before building,
# then delete images from cdn/ that the new build doesn't use
BUILD := rm -rf node_modules/@nulllogic/astro-kompressor node_modules/@nulllogic/astro-linkhound && npm i -f --no-audit --no-fund && npm run build && node scripts/prune-cdn.mjs

cloud:
	@echo "[Applying TerraForm]"
	docker container run -it --rm -v ~/.aws:/root/.aws -e TF_VAR_google_site_verification=$(TF_VAR_google_site_verification) -v ${CURRENT_DIR}/cloud:/tf --workdir /tf hashicorp/terraform:latest init
	docker container run -it --rm -v ~/.aws:/root/.aws -e TF_VAR_google_site_verification=$(TF_VAR_google_site_verification) -v ${CURRENT_DIR}/cloud:/tf --workdir /tf hashicorp/terraform:latest plan
	docker container run -it --rm -v ~/.aws:/root/.aws \
			-e TF_VAR_google_site_verification=$(TF_VAR_google_site_verification) \
			-v ${CURRENT_DIR}/cloud:/tf \
			--workdir /tf hashicorp/terraform:latest apply

build:
	@echo "[Building Docker image]"
	docker build -t nulllab . -f ${CURRENT_DIR}/.config/docker/watch.Dockerfile

watch:
	@echo "✨👉 \033[0;32mRunning\033[0m Docker 🐳 NullLab (Astro + imgproxy)"
	docker compose up --remove-orphans

html :
	docker compose run --rm -e INDEXNOW_KEY="--blank--" astro sh -c "$(BUILD)"

# Compares cdn/ with cdn.nulllab.net. File names contain a hash of the content, so the
# same name and size = the same image: it is kept as is, only the differences are synced
CDN_SYNC := s3 sync /cdn s3://cdn.nulllab.net --size-only --exclude "*.tmp" --exclude "*.DS_Store" \
			--cache-control "public, max-age=${CACHE_CONTROL}, immutable"
AWS := docker run --rm -v ~/.aws:/root/.aws -v ${CURRENT_DIR}/cdn:/cdn:ro -v ${CURRENT_DIR}/frontend:/dist:ro public.ecr.aws/aws-cli/aws-cli:latest

cdn-check :
	@echo "[Comparing cdn/ with cdn.nulllab.net, nothing is changed]"
	@$(AWS) $(CDN_SYNC) --delete --dryrun > /tmp/nulllab-cdn-check.txt
	@echo "Images in cdn/:    $$(find cdn -type f ! -name .DS_Store ! -name '*.tmp' | wc -l)"
	@echo "To upload:         $$(grep -c ') upload:' /tmp/nulllab-cdn-check.txt)"
	@echo "To delete on CDN:  $$(grep -c ') delete:' /tmp/nulllab-cdn-check.txt)"
	@echo "Full list:         /tmp/nulllab-cdn-check.txt"

# Order matters: new files first, old ones last, so the live site never links to a missing file.
# Every step stops the publish if it fails.
sync :
	docker compose run --rm astro sh -c "$(BUILD)"
	@echo "[1/4 Uploading new images to cdn.nulllab.net]"
	$(AWS) $(CDN_SYNC) --no-progress
	@echo "[2/4 Uploading website to nulllab.net]"
	$(AWS) s3 sync /dist/_astro s3://nulllab.net/_astro --size-only --no-progress --exclude "*.DS_Store" --cache-control "max-age=${CACHE_CONTROL}"
	$(AWS) s3 sync /dist s3://nulllab.net --no-progress --exclude "_astro/*" --exclude "*.DS_Store"
	@echo "[3/4 Refreshing the CloudFront cache]"
	@id=$$($(AWS) cloudfront create-invalidation --distribution-id ${CLOUDFRONT_ID} --paths '/*' --query Invalidation.Id --output text) && \
		$(AWS) cloudfront wait invalidation-completed --distribution-id ${CLOUDFRONT_ID} --id $$id
	@echo "[4/4 Deleting files the new version no longer uses]"
	$(AWS) s3 sync /dist s3://nulllab.net --size-only --delete --no-progress --exclude "*.DS_Store"
	$(AWS) $(CDN_SYNC) --delete --no-progress

clean :
	docker compose down --rmi all -v --remove-orphans