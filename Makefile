.PHONY: cloud build clean sync watch html

CURRENT_DIR := $(PWD)
SCSSLEON_DIR := ~/Developer/my/scssleon
CLOUDFRONT_ID := $(shell docker container run -it --rm -v ~/.aws:/root/.aws -v ${CURRENT_DIR}/cloud:/tf --workdir /tf hashicorp/terraform:latest output -raw cloudfront_id)
CACHE_CONTROL := 31536000# 1 year

include .env

# Reinstall the local astro-kompressor and astro-linkhound (see compose.yaml) before building
BUILD := rm -rf node_modules/@nulllogic/astro-kompressor node_modules/@nulllogic/astro-linkhound && npm i -f --no-audit --no-fund && npm run build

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

sync :
	docker compose run --rm astro sh -c "$(BUILD)"
	@echo "[Uploading images to cdn.nulllab.net]"
	docker run --rm -it -v ~/.aws:/root/.aws -v ${CURRENT_DIR}/cdn:/cdn public.ecr.aws/aws-cli/aws-cli:latest \
			s3 sync /cdn s3://cdn.nulllab.net --exclude "*.tmp" --exclude ".DS_Store" \
			--cache-control "public, max-age=${CACHE_CONTROL}, immutable"
	@echo "[Uploading website to nulllab.net]"
	docker run --rm -it -v ~/.aws:/root/.aws public.ecr.aws/aws-cli/aws-cli:latest s3 rm s3://nulllab.net --recursive
	docker run --rm -it -v ~/.aws:/root/.aws -v ${CURRENT_DIR}/frontend:/dist public.ecr.aws/aws-cli/aws-cli:latest \
			s3 cp /dist s3://nulllab.net --recursive --exclude "_astro/*"
	docker run --rm -it -v ~/.aws:/root/.aws -v ${CURRENT_DIR}/frontend:/dist public.ecr.aws/aws-cli/aws-cli:latest \
			s3 cp /dist/_astro s3://nulllab.net/_astro --recursive --cache-control "max-age=${CACHE_CONTROL}"
	docker run --rm -it -v ~/.aws:/root/.aws public.ecr.aws/aws-cli/aws-cli:latest cloudfront \
			create-invalidation --distribution-id ${CLOUDFRONT_ID} --paths '/*'

clean :
	docker compose down --rmi all -v --remove-orphans