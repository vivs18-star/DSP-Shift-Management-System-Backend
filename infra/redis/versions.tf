terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # State: one Terraform workspace per stage (testing / staging / production),
  # selected by scripts/infra/redis-apply.sh. State holds the Redis auth token,
  # so it is git-ignored. To move it to S3, add a `backend "s3" {}` block here
  # and pass -backend-config at `terraform init`.
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = "rivergrand"
      Environment = var.stage
      Component   = "api"
      ManagedBy   = "terraform"
      Repo        = "Altis-Software/UnityDspAPI"
      Owner       = "phastings@503cm.com"
      CostCenter  = "rivergrand"
    }
  }
}
