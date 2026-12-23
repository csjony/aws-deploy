# Runs with `terraform test`. The AWS provider is mocked, so this never touches an AWS
# account: Terraform plans and "applies" the whole configuration against made-up IDs, and
# each run checks a property the design depends on.

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = {
      names = ["eu-west-1a", "eu-west-1b", "eu-west-1c"]
    }
  }
  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }
}

mock_provider "random" {}

run "database_is_private_encrypted_and_tls_only" {
  assert {
    condition     = aws_db_instance.main.publicly_accessible == false
    error_message = "The database must not be reachable from the internet."
  }
  assert {
    condition     = aws_db_instance.main.storage_encrypted
    error_message = "Database storage must be encrypted."
  }
  assert {
    condition     = aws_db_instance.main.backup_retention_period >= 7 && aws_db_instance.main.deletion_protection
    error_message = "The database needs a week of backups and deletion protection."
  }
  assert {
    condition     = contains([for p in aws_db_parameter_group.main.parameter : "${p.name}=${p.value}"], "rds.force_ssl=1")
    error_message = "The database must refuse connections without TLS."
  }
  assert {
    condition     = alltrue([for id in aws_db_subnet_group.main.subnet_ids : contains(aws_subnet.private[*].id, id)])
    error_message = "The database must sit in the private subnets only."
  }
}

run "only_the_load_balancer_reaches_the_api_and_only_the_api_the_database" {
  assert {
    condition     = aws_vpc_security_group_ingress_rule.app_from_alb.referenced_security_group_id == aws_security_group.alb.id
    error_message = "The API must accept traffic only from the load balancer's security group."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.db_from_app.referenced_security_group_id == aws_security_group.app.id
    error_message = "The database must accept traffic only from the API's security group."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.db_from_app.from_port == 5432 && aws_vpc_security_group_ingress_rule.db_from_app.to_port == 5432
    error_message = "The database rule must open PostgreSQL's port and nothing else."
  }
  assert {
    condition     = aws_flow_log.rejected.traffic_type == "REJECT"
    error_message = "Rejected traffic must be logged."
  }
}

run "the_container_is_locked_down_and_gets_secrets_from_secrets_manager" {
  assert {
    condition     = jsondecode(aws_ecs_task_definition.api.container_definitions)[0].readonlyRootFilesystem
    error_message = "The container's filesystem must be read-only."
  }
  assert {
    condition     = toset([for s in jsondecode(aws_ecs_task_definition.api.container_definitions)[0].secrets : s.name]) == toset(["DATABASE_URL", "JWT_SECRET"])
    error_message = "Both secrets must come from Secrets Manager."
  }
  assert {
    condition     = !can(jsondecode(aws_ecs_task_definition.api.container_definitions)[0].environment)
    error_message = "No plain environment variables: anything sensitive belongs in secrets."
  }
  assert {
    condition     = aws_ecs_service.api.deployment_circuit_breaker[0].rollback
    error_message = "A deploy that never gets healthy must roll back."
  }
}

run "images_are_immutable_and_scanned" {
  assert {
    condition     = aws_ecr_repository.api.image_tag_mutability == "IMMUTABLE"
    error_message = "A tag must always mean the same image."
  }
  assert {
    condition     = aws_ecr_repository.api.image_scanning_configuration[0].scan_on_push
    error_message = "Images must be scanned for vulnerabilities when pushed."
  }
}

run "http_redirects_to_https_once_there_is_a_certificate" {
  variables {
    certificate_arn = "arn:aws:acm:eu-west-1:123456789012:certificate/00000000-0000-0000-0000-000000000000"
  }
  assert {
    condition     = length(aws_lb_listener.https) == 1 && aws_lb_listener.https[0].ssl_policy == "ELBSecurityPolicy-TLS13-1-2-2021-06"
    error_message = "HTTPS must use the TLS 1.3 policy."
  }
  assert {
    condition     = aws_lb_listener.http.default_action[0].type == "redirect"
    error_message = "Port 80 must redirect to HTTPS."
  }
}

run "without_a_certificate_it_serves_http_for_a_first_deploy" {
  assert {
    condition     = length(aws_lb_listener.https) == 0 && aws_lb_listener.http.default_action[0].type == "forward"
    error_message = "With no certificate there's no HTTPS listener, and port 80 forwards."
  }
}

run "autoscaling_follows_the_variables" {
  variables {
    desired_count = 2
    max_count     = 6
    cpu_target    = 55
  }
  assert {
    condition     = aws_appautoscaling_target.api.min_capacity == 2 && aws_appautoscaling_target.api.max_capacity == 6
    error_message = "Autoscaling must run between desired_count and max_count tasks."
  }
  assert {
    condition     = aws_appautoscaling_policy.api_cpu.target_tracking_scaling_policy_configuration[0].target_value == 55
    error_message = "Autoscaling must track cpu_target."
  }
}

run "rejects_a_log_retention_cloudwatch_does_not_offer" {
  command = plan
  variables {
    log_retention_days = 45
  }
  expect_failures = [var.log_retention_days]
}

run "rejects_too_many_tasks" {
  command = plan
  variables {
    max_count = 50
  }
  expect_failures = [var.max_count]
}
