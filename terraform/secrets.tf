# The API reads DATABASE_URL and JWT_SECRET from Secrets Manager at startup.
# ECS injects them as environment variables; they never appear in the task definition.

resource "random_password" "jwt" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "database_url" {
  # checkov:skip=CKV_AWS_149:Encrypted with the account's AWS-managed key; a customer key adds a monthly cost.
  # checkov:skip=CKV2_AWS_57:Rotating it needs a rotation Lambda that changes the database password too; rotate by re-applying with a new password.
  name                    = "${var.project}/database-url"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id     = aws_secretsmanager_secret.database_url.id
  secret_string = "postgresql+psycopg://${aws_db_instance.main.username}:${random_password.db.result}@${aws_db_instance.main.address}:5432/${aws_db_instance.main.db_name}?sslmode=require"
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  # checkov:skip=CKV_AWS_149:Encrypted with the account's AWS-managed key; a customer key adds a monthly cost.
  # checkov:skip=CKV2_AWS_57:Rotating the signing key signs everyone out; rotate it on purpose with terraform apply -replace.
  name                    = "${var.project}/jwt-secret"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "jwt_secret" {
  secret_id     = aws_secretsmanager_secret.jwt_secret.id
  secret_string = random_password.jwt.result
}
