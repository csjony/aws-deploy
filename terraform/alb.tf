locals {
  https = var.certificate_arn != ""
}

resource "aws_lb" "main" {
  # checkov:skip=CKV_AWS_91:Access logs need an S3 bucket and cost storage; the 5xx, latency and health alarms cover a service this size.
  # checkov:skip=CKV2_AWS_28:AWS WAF has a fixed monthly cost per web ACL; add one in front for public launch.
  name                       = var.project
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = aws_subnet.public[*].id
  drop_invalid_header_fields = true
  enable_deletion_protection = var.deletion_protection
}

resource "aws_lb_target_group" "api" {
  # checkov:skip=CKV_AWS_378:TLS ends at the load balancer; from there to the tasks traffic stays inside the VPC, and only the load balancer's security group may connect.
  name        = var.project
  port        = var.container_port
  protocol    = "HTTP"
  target_type = "ip" # required for Fargate
  vpc_id      = aws_vpc.main.id

  # /health also checks the database connection.
  health_check {
    path                = "/health"
    matcher             = "200"
    interval            = 15
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }

  deregistration_delay = 30
}

# With a certificate: HTTPS on 443, and port 80 redirects to it.
resource "aws_lb_listener" "https" {
  count             = local.https ? 1 : 0
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

resource "aws_lb_listener" "http" {
  # checkov:skip=CKV_AWS_2:Redirects to HTTPS once certificate_arn is set; without a certificate it serves HTTP so a first deploy works.
  # checkov:skip=CKV_AWS_378:Same listener: plain HTTP only until a certificate is set.
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = local.https ? "redirect" : "forward"
    target_group_arn = local.https ? null : aws_lb_target_group.api.arn

    dynamic "redirect" {
      for_each = local.https ? [1] : []
      content {
        port        = "443"
        protocol    = "HTTPS"
        status_code = "HTTP_301"
      }
    }
  }
}
