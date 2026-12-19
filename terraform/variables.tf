variable "region" {
  description = "AWS region to deploy to."
  type        = string
  default     = "eu-west-1"
}

variable "project" {
  description = "Name prefix for every resource."
  type        = string
  default     = "expense-api"
}

variable "vpc_cidr" {
  description = "Address range for the VPC."
  type        = string
  default     = "10.20.0.0/16"
}

variable "image_tag" {
  description = "Tag of the expense-api image in ECR to run."
  type        = string
  default     = "latest"
}

variable "container_port" {
  description = "Port the API listens on inside the container."
  type        = number
  default     = 8000
}

variable "task_cpu" {
  description = "Fargate CPU units (256 = 0.25 vCPU)."
  type        = number
  default     = 256
}

variable "task_memory" {
  description = "Fargate memory in MiB."
  type        = number
  default     = 512
}

variable "desired_count" {
  description = "How many API tasks to run."
  type        = number
  default     = 1

  validation {
    condition     = var.desired_count >= 1 && var.desired_count <= 10
    error_message = "desired_count must be between 1 and 10."
  }
}

variable "db_instance_class" {
  description = "RDS instance size."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_multi_az" {
  description = "Run a standby database in a second availability zone (costs about twice as much)."
  type        = bool
  default     = false
}

variable "db_deletion_protection" {
  description = "Stop the database from being deleted by accident. Turn off only to tear down."
  type        = bool
  default     = true
}

variable "certificate_arn" {
  description = "ACM certificate for HTTPS. Leave empty to serve plain HTTP (demo only)."
  type        = string
  default     = ""
}

variable "alarm_email" {
  description = "Email that receives alarm notifications. Leave empty to skip the subscription."
  type        = string
  default     = ""
}

variable "github_repository" {
  description = "owner/name of the repository allowed to deploy through GitHub Actions OIDC."
  type        = string
  default     = "csjony/expense-api"
}

variable "create_github_oidc_provider" {
  description = "Create the GitHub OIDC provider. Set false if the account already has one."
  type        = bool
  default     = true
}
