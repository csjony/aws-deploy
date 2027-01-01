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
  description = "Image tag for the first task definition. Later deploys register their own, tagged with the commit."
  type        = string
  default     = "initial"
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
  description = "How many API tasks to start with; autoscaling moves it between this and max_count."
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

variable "max_count" {
  description = "The most API tasks autoscaling may run."
  type        = number
  default     = 4

  validation {
    condition     = var.max_count >= 1 && var.max_count <= 20
    error_message = "max_count must be between 1 and 20."
  }
}

variable "cpu_target" {
  description = "Average CPU, in percent, that autoscaling keeps the API tasks at."
  type        = number
  default     = 60

  validation {
    condition     = var.cpu_target >= 20 && var.cpu_target <= 90
    error_message = "cpu_target must be between 20 and 90."
  }
}

variable "log_retention_days" {
  description = "How long CloudWatch keeps the API's logs and the rejected-traffic flow logs."
  type        = number
  default     = 30

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653], var.log_retention_days)
    error_message = "log_retention_days must be a retention period CloudWatch Logs accepts, such as 30, 90 or 365."
  }
}

variable "deletion_protection" {
  description = "Stop the load balancer from being deleted by accident. Turn off only to tear down."
  type        = bool
  default     = true
}

variable "db_password_version" {
  description = "Raise by one to give the database a new password. Then start a new deployment, so the tasks read it."
  type        = number
  default     = 1
}

variable "jwt_secret_version" {
  description = "Raise by one for a new token signing key. Everyone signs in again after the next deployment."
  type        = number
  default     = 1
}
