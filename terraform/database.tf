resource "aws_db_subnet_group" "main" {
  name       = var.project
  subnet_ids = aws_subnet.private[*].id
}

# Every connection must use TLS, and slow queries and schema changes are logged.
resource "aws_db_parameter_group" "main" {
  name   = var.project
  family = "postgres16"

  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "1000" # milliseconds
  }
  parameter {
    name  = "log_statement"
    value = "ddl"
  }
}

resource "aws_db_instance" "main" {
  # checkov:skip=CKV_AWS_157:Multi-AZ doubles the database cost; db_multi_az = true turns it on.
  # checkov:skip=CKV_AWS_353:Performance Insights isn't available on the small instance classes this defaults to.
  # checkov:skip=CKV_AWS_118:Enhanced monitoring sends OS metrics to CloudWatch Logs at extra cost; the CPU and storage alarms cover this size.
  identifier     = var.project
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  allocated_storage     = 20
  max_allocated_storage = 100 # storage grows on its own up to this
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name  = "expenses"
  username = "expenses"

  # Write-only: Terraform hands the password over and keeps no copy in its state or plan.
  password_wo         = ephemeral.aws_secretsmanager_secret_version.db_password.secret_string
  password_wo_version = var.db_password_version

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]
  parameter_group_name   = aws_db_parameter_group.main.name

  iam_database_authentication_enabled = true
  enabled_cloudwatch_logs_exports     = ["postgresql", "upgrade"]
  publicly_accessible                 = false
  multi_az                            = var.db_multi_az

  backup_retention_period    = 7
  auto_minor_version_upgrade = true
  deletion_protection        = var.db_deletion_protection
  skip_final_snapshot        = false
  final_snapshot_identifier  = "${var.project}-final"
  copy_tags_to_snapshot      = true
}
