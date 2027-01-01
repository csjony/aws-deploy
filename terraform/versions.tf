terraform {
  required_version = ">= 1.11" # write-only arguments, which keep the secrets out of the state

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # State describes the whole account layout (no secrets), so keep it in an encrypted, private bucket.
  # Uncomment and set your own bucket before the first apply:
  #
  # backend "s3" {
  #   bucket       = "your-terraform-state-bucket"
  #   key          = "expense-api/terraform.tfstate"
  #   region       = "eu-west-1"
  #   encrypt      = true
  #   use_lockfile = true
  # }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
    }
  }
}
