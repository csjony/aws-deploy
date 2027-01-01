<div align="center">

# AWS deploy

**Production AWS for a small API in Terraform: ECS Fargate, RDS, autoscaling and keyless deploys, with 9 terraform tests and 190 security checks on every push.**

<p><a href="https://csjony.github.io/aws-deploy/"><img alt="Open the demo" src="https://img.shields.io/badge/Open%20the%20demo-try%20to%20break%20it-14284b?style=for-the-badge"></a></p>

<p><a href="https://github.com/csjony/aws-deploy/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/csjony/aws-deploy/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/csjony/aws-deploy/actions/workflows/pages.yml"><img alt="Demo site build" src="https://github.com/csjony/aws-deploy/actions/workflows/pages.yml/badge.svg"></a><br>
<img alt="Terraform" src="https://img.shields.io/badge/Terraform-844FBA?style=flat-square&logo=terraform&logoColor=white">
<img alt="AWS ECS Fargate" src="https://img.shields.io/badge/AWS%20ECS%20Fargate-FF9900?style=flat-square">
<img alt="RDS PostgreSQL" src="https://img.shields.io/badge/RDS%20PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white">
<img alt="GitHub OIDC" src="https://img.shields.io/badge/GitHub%20OIDC-181717?style=flat-square&logo=github&logoColor=white">
<img alt="Checkov" src="https://img.shields.io/badge/Checkov-6E40C9?style=flat-square">
<img alt="Trivy" src="https://img.shields.io/badge/Trivy-1904DA?style=flat-square">
<img alt="license MIT" src="https://img.shields.io/badge/license%20MIT-64748b?style=flat-square"></p>

</div>

> Portfolio project, built with AI-assisted engineering.

![AWS deploy demo: a request crosses the map, three back doors are refused, traffic adds tasks, a bad release rolls back, and each step shows the Terraform line behind it](docs/walkthrough.gif)

**[Open the demo](https://csjony.github.io/aws-deploy/)** and try to break it: go in by the back door, send too much traffic, ship a bad release, deploy from a copied repository. Each step shows the Terraform line that decides what happens. The page works that out from the Terraform itself, so opening a port in a security group changes the story.

The Terraform runs [Spendwise](https://github.com/csjony/expense-api) (FastAPI and PostgreSQL) on AWS: ECS Fargate behind a load balancer with autoscaling, RDS PostgreSQL that only takes TLS, secrets in Secrets Manager, VPC flow logs, CloudWatch alarms, and deploys from GitHub Actions through OIDC with no stored AWS keys.

**Cost:** nothing here runs or costs money until you `terraform apply` it in your own AWS account. Once applied, the load balancer, Fargate task and database are billed while they exist; run `terraform destroy` when you're done.

## For reviewers

**What it shows, in 30 seconds**

- Least privilege by design: the database is private and only takes connections from the API, the API only from the load balancer, and the deploy role is trusted only for one repository's main branch.
- Infrastructure tested like code: `terraform test` with a mocked provider checks what the design depends on, and Checkov fails the build on any new finding.
- No secret in the Terraform state: passwords are ephemeral and written through write-only arguments, and raising one number changes the database, its secret and the connection URL together.
- Supply-chain care: images scanned with Trivy, ECR tags immutable and encrypted, every action in the deploy workflow pinned to a commit, rollbacks to the previous task definition.
- Operations: autoscaling on CPU, alarms to SNS, flow logs and log retention set by variables.

**Code worth reading**

| File | Why |
| --- | --- |
| [`terraform/network.tf`](terraform/network.tf) | VPC, subnets and security groups, each rule with a description |
| [`terraform/github_oidc.tf`](terraform/github_oidc.tf) | Keyless deploys: the OIDC trust limited to one repo and branch |
| [`terraform/secrets.tf`](terraform/secrets.tf) | Ephemeral passwords and write-only arguments: generated, handed to AWS, never stored by Terraform |
| [`terraform/database.tf`](terraform/database.tf) | RDS that only takes TLS, with IAM auth and logs |
| [`terraform/tests/security.tftest.hcl`](terraform/tests/security.tftest.hcl) | The tests, against a mocked AWS provider |
| [`demo/stories.js`](demo/stories.js) | The demo's stories, worked out from the security group rules and settings |
| [`docs/deploy-workflow.yml`](docs/deploy-workflow.yml) | The deploy workflow: build, scan, push, roll out |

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
  GitHub Actions ──OIDC──▶ IAM role ──▶ push to ECR, new task definition, update the service
  Autoscaling ──▶ 1 to 4 tasks on CPU          VPC flow logs ──▶ rejected traffic
```

## What it shows

- **Network isolation.** Traffic can only flow internet → load balancer → API → database. Each hop is a security group that references the one before it, not an IP range. The database sits in private subnets with no route out.
- **No secrets in code, state or task definitions.** Terraform generates the database password and the JWT secret, writes them to Secrets Manager through write-only arguments that its state and plans don't keep, and ECS injects them into the container at start. Raise `db_password_version` or `jwt_secret_version` and start a deployment to rotate one. Only the ECS execution role can read them.
- **Least-privilege IAM.** The app's own role has no permissions. The deploy role can push to one ECR repository, register a task definition that passes only this service's two roles, and update one ECS service, and only GitHub Actions runs on `main` of one repository can assume it.
- **TLS to the database.** A parameter group sets `rds.force_ssl`, so the database refuses unencrypted connections. IAM database authentication is on, and slow queries and schema changes go to CloudWatch Logs.
- **Immutable, scanned images.** ECR tags can't be moved. The deploy workflow scans the image with Trivy before it reaches AWS, tags it with its commit, and rolls it out as a new task definition revision, so the previous revision is the rollback.
- **Autoscaling.** CPU target tracking between `desired_count` and `max_count`, quick to add tasks and slow to remove them.
- **Visibility.** VPC flow logs record rejected connections, and the VPC's default security group allows nothing.
- **Keyless CI/CD.** GitHub Actions gets a short-lived token through OIDC. No long-lived AWS access keys are stored anywhere.
- **Safe deploys.** The ECS deployment circuit breaker rolls back a release that never becomes healthy. The load balancer health check hits `/health`, which also checks the database.
- **Monitoring.** Alarms on 5xx errors, p95 latency, unhealthy tasks, API CPU, database CPU and low database storage, sent to email through SNS. Logs are kept for `log_retention_days` (30 by default).
- **Data safety.** Encrypted storage, 7 days of automatic backups, storage that grows on its own, deletion protection and a final snapshot on delete.
- **HTTPS when you have a certificate.** Set `certificate_arn` and port 80 redirects to TLS 1.3/1.2 on 443.
- **Cost-aware.** API tasks run in public subnets with public IPs (locked down by their security group) instead of paying for a NAT gateway. One small task and a `db.t4g.micro` by default, and an ECR lifecycle rule that keeps only the 20 newest images.

## Files

```
terraform/
  versions.tf         Terraform and provider versions, S3 backend (commented)
  variables.tf        every setting, with defaults
  network.tf          VPC, subnets in 2 AZs, routes, security groups, flow logs
  database.tf         RDS PostgreSQL and its parameter group
  secrets.tf          generated secrets in Secrets Manager
  ecr.tf              image repository with scanning and a lifecycle rule
  alb.tf              load balancer, target group, HTTP/HTTPS listeners
  ecs.tf              cluster, IAM roles, task definition, service
  autoscaling.tf      CPU target tracking for the service
  monitoring.tf       SNS topic and CloudWatch alarms
  github_oidc.tf      GitHub OIDC provider and the deploy role
  outputs.tf          URL, ECR address, deploy role ARN, cluster, service, task family
  tests/              terraform test runs against a mocked AWS provider
docs/deploy-workflow.yml   GitHub Actions deploy workflow for the app repo
```

## Deploying

You need Terraform 1.11+, AWS credentials for your account, and Docker.

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars    # set region and alarm_email
# Recommended: uncomment the S3 backend in versions.tf, so the state isn't on one laptop
terraform init
terraform plan
terraform apply
```

Then push the first image and start the service:

```bash
ECR=$(terraform output -raw ecr_repository_url)
aws ecr get-login-password | docker login --username AWS --password-stdin "${ECR%%/*}"
docker build -t "$ECR:initial" ../../expense-api && docker push "$ECR:initial"
aws ecs update-service --cluster "$(terraform output -raw ecs_cluster)" \
  --service "$(terraform output -raw ecs_service)" --force-new-deployment
curl "$(terraform output -raw api_url)/health"
```

For automatic deploys, copy `docs/deploy-workflow.yml` into the expense-api repo and set the repository variables it lists, using the values from `terraform output`.

To tear down: set `db_deletion_protection = false` and `deletion_protection = false`, apply, then `terraform destroy`. A final database snapshot is kept.

## Checks

CI runs on every push and never connects to an AWS account:

- `terraform fmt -check`, `terraform validate` and `tflint`
- `terraform test`: plans and applies the whole configuration against a mocked AWS provider and checks what the design depends on, such as a private, encrypted, TLS-only database, security groups that only let the previous hop in, a read-only container that gets its secrets from Secrets Manager, secrets kept out of the state and changed everywhere at once, immutable scanned images, the HTTPS redirect and the autoscaling bounds
- Checkov: no failed checks. The findings accepted on purpose (a NAT gateway, WAF or customer KMS keys left out for cost, for example) each carry a `checkov:skip` comment with the reason, next to the resource
- The demo page: a browser plays all six stories on a desktop and a phone, and checks them against the Terraform and for accessibility

## Trade-offs and what I'd change for production

- **The API connects as the database's owner.** A separate role without schema rights would limit what a bug can do; it needs a migration step that runs as the owner before each deploy.
- **TLS to the database is required but not verified.** `sslmode=require` encrypts without checking who answers. `verify-full` needs Amazon's CA bundle in the image.
- **No NAT gateway.** Cheaper, but tasks need public IPs. With a NAT gateway or VPC endpoints for ECR, Secrets Manager and CloudWatch, tasks could move to private subnets.
- **Costs left out on purpose.** WAF, load balancer access logs, customer-managed KMS keys and a one-year log retention each add a monthly cost; the page lists each one Checkov flags, with why. Turn them on for a regulated or high-traffic service.
- **Next:** AWS WAF on the load balancer, multi-AZ database, Route 53 and ACM managed in the same code, and separate staging and production workspaces.
