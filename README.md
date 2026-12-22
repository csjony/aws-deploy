# aws-deploy

**Terraform** that runs [expense-api](https://github.com/csjony/expense-api) (FastAPI + PostgreSQL) on **AWS**: ECS Fargate behind a load balancer, RDS PostgreSQL, secrets in Secrets Manager, CloudWatch logs and alarms, and keyless deploys from GitHub Actions through OIDC.

> Portfolio project, built with AI-assisted engineering. I designed it, reviewed every file and can walk through any part of it.

**[See the architecture page](https://csjony.github.io/aws-deploy/)**: the design, every resource by file, the keyless deploy workflow, and the validate and lint results from the latest CI run.

**Cost:** nothing here runs or costs money until you `terraform apply` it in your own AWS account. Once applied, the load balancer, Fargate task and database are billed while they exist. Check the AWS pricing calculator for your region, and run `terraform destroy` when you're done.

## Architecture

```
                 Internet
                    │  80 / 443
          ┌─────────▼──────────┐
          │ Application Load    │   public subnets, 2 AZs
          │ Balancer            │
          └─────────┬──────────┘
                    │  8000 (only from the ALB's security group)
          ┌─────────▼──────────┐       ┌──────────────────┐
          │ ECS Fargate:        │──────▶│ Secrets Manager   │ DATABASE_URL, JWT_SECRET
          │ expense-api tasks   │       └──────────────────┘
          │                     │──────▶ CloudWatch Logs
          └─────────┬──────────┘
                    │  5432 (only from the API's security group)
          ┌─────────▼──────────┐
          │ RDS PostgreSQL 16   │   private subnets, no internet route
          │ encrypted, backups  │
          └────────────────────┘

  CloudWatch alarms ──▶ SNS ──▶ email
  GitHub Actions ──OIDC──▶ IAM role ──▶ push to ECR, restart the ECS service
```

## What it shows

- **Network isolation.** Traffic can only flow internet → load balancer → API → database. Each hop is a security group that references the one before it, not an IP range. The database sits in private subnets with no route out.
- **No secrets in code or task definitions.** Terraform generates the database password and the JWT secret, stores them in Secrets Manager, and ECS injects them into the container at start. Only the ECS execution role can read them.
- **Least-privilege IAM.** The app's own role has no permissions. The deploy role can push to one ECR repository and update one ECS service, and only GitHub Actions runs on `main` of one repository can assume it.
- **Keyless CI/CD.** GitHub Actions gets a short-lived token through OIDC. No long-lived AWS access keys are stored anywhere.
- **Safe deploys.** The ECS deployment circuit breaker rolls back a release that never becomes healthy. The load balancer health check hits `/health`, which also checks the database.
- **Monitoring.** Alarms on 5xx errors, p95 latency, unhealthy tasks, API CPU, database CPU and low database storage, sent to email through SNS. Logs are kept for 30 days.
- **Data safety.** Encrypted storage, 7 days of automatic backups, storage that grows on its own, deletion protection and a final snapshot on delete.
- **HTTPS when you have a certificate.** Set `certificate_arn` and port 80 redirects to TLS 1.3/1.2 on 443.
- **Cost-aware.** API tasks run in public subnets with public IPs (locked down by their security group) instead of paying for a NAT gateway. One small task and a `db.t4g.micro` by default, and an ECR lifecycle rule that keeps only the 20 newest images.

## Files

```
terraform/
  versions.tf         Terraform and provider versions, S3 backend (commented)
  variables.tf        every setting, with defaults
  network.tf          VPC, subnets in 2 AZs, routes, security groups
  database.tf         RDS PostgreSQL
  secrets.tf          generated secrets in Secrets Manager
  ecr.tf              image repository with scanning and a lifecycle rule
  alb.tf              load balancer, target group, HTTP/HTTPS listeners
  ecs.tf              cluster, IAM roles, task definition, service
  monitoring.tf       SNS topic and CloudWatch alarms
  github_oidc.tf      GitHub OIDC provider and the deploy role
  outputs.tf          URL, ECR address, deploy role ARN
docs/deploy-workflow.yml   GitHub Actions deploy workflow for the app repo
```

## Deploying

You need Terraform 1.10+, AWS credentials for your account, and Docker.

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars    # set region and alarm_email
# Recommended: uncomment the S3 backend in versions.tf (state contains secrets)
terraform init
terraform plan
terraform apply
```

Then push the first image and start the service:

```bash
ECR=$(terraform output -raw ecr_repository_url)
aws ecr get-login-password | docker login --username AWS --password-stdin "${ECR%%/*}"
docker build -t "$ECR:latest" ../../expense-api && docker push "$ECR:latest"
aws ecs update-service --cluster "$(terraform output -raw ecs_cluster)" \
  --service "$(terraform output -raw ecs_service)" --force-new-deployment
curl "$(terraform output -raw api_url)/health"
```

For automatic deploys, copy `docs/deploy-workflow.yml` into the expense-api repo and set the repository variables it lists, using the values from `terraform output`.

To tear down: set `db_deletion_protection = false`, apply, then `terraform destroy`. A final database snapshot is kept.

## Checks

CI runs `terraform fmt -check`, `terraform init -backend=false`, `terraform validate` and `tflint` on every push. It never connects to an AWS account.

## Trade-offs and what I'd change for production

- **State holds the generated passwords.** Keep it in an encrypted S3 bucket with restricted access (the commented backend). Next step: RDS-managed master credentials with rotation, and IAM database authentication.
- **No NAT gateway.** Cheaper, but tasks need public IPs. With a NAT gateway or VPC endpoints for ECR, Secrets Manager and CloudWatch, tasks could move to private subnets.
- **`latest` image tag.** Simple to deploy. Production would deploy immutable tags (the git SHA) through a new task definition revision.
- **Next:** autoscaling on CPU and request count, AWS WAF on the load balancer, multi-AZ database, Route 53 and ACM managed in the same code, and separate staging and production workspaces.
