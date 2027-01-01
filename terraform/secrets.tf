# The API reads DATABASE_URL and JWT_SECRET from Secrets Manager at startup.
# ECS injects them as environment variables; they never appear in the task definition.
#
# They don't appear in Terraform's state or plan files either. The passwords are ephemeral (made
# during the run and forgotten) and written through write-only arguments, which Terraform sends to
# AWS and doesn't store. Raising a version number below makes a new value.

ephemeral "random_password" "db" {
  length  = 32
  special = false # keeps the connection URL simple to build
}

ephemeral "random_password" "jwt" {
  length  = 48
  special = false
}

# The database password lives here first, and both the database and the connection URL read it
# back. So a run that stops halfway and is started again still ends with one password everywhere.
resource "aws_secretsmanager_secret" "db_password" {
  # checkov:skip=CKV_AWS_149:Encrypted with the account's AWS-managed key; a customer key adds a monthly cost.
  # checkov:skip=CKV2_AWS_57:Rotated by raising db_password_version, which changes the database, this secret and the URL together.
  name                    = "${var.project}/db-password"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "db_password" {
  secret_id                = aws_secretsmanager_secret.db_password.id
  secret_string_wo         = ephemeral.random_password.db.result
  secret_string_wo_version = var.db_password_version
}

ephemeral "aws_secretsmanager_secret_version" "db_password" {
  secret_id = aws_secretsmanager_secret_version.db_password.secret_id
}

resource "aws_secretsmanager_secret" "database_url" {
  # checkov:skip=CKV_AWS_149:Encrypted with the account's AWS-managed key; a customer key adds a monthly cost.
  # checkov:skip=CKV2_AWS_57:Rotated by raising db_password_version, which changes the database, this secret and the password together.
  name                    = "${var.project}/database-url"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id                = aws_secretsmanager_secret.database_url.id
  secret_string_wo         = "postgresql+psycopg://${aws_db_instance.main.username}:${ephemeral.aws_secretsmanager_secret_version.db_password.secret_string}@${aws_db_instance.main.address}:5432/${aws_db_instance.main.db_name}?sslmode=require"
  secret_string_wo_version = var.db_password_version
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  # checkov:skip=CKV_AWS_149:Encrypted with the account's AWS-managed key; a customer key adds a monthly cost.
  # checkov:skip=CKV2_AWS_57:Rotating the signing key signs everyone out, so it happens on purpose, by raising jwt_secret_version.
  name                    = "${var.project}/jwt-secret"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "jwt_secret" {
  secret_id                = aws_secretsmanager_secret.jwt_secret.id
  secret_string_wo         = ephemeral.random_password.jwt.result
  secret_string_wo_version = var.jwt_secret_version
}
