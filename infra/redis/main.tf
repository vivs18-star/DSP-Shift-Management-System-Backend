# ElastiCache Redis for one RiverGrand stage (issue #1048).
#
# One replication group per stage; never shared across testing / staging /
# production. Cluster mode disabled (the API uses a single ioredis connection,
# not a Redis Cluster client). Private subnets only, TLS in transit, encryption
# at rest, AUTH token, maxmemory-policy allkeys-lru.
#
# Holds non-PHI cache data only. The API fails open to Postgres if it is down.

locals {
  name = "rivergrand-redis-${var.stage}"
}

data "aws_vpc" "this" {
  id = var.vpc_id
}

# Private subnets = subnets in the VPC that do not auto-assign public IPs,
# unless subnet_ids is passed explicitly.
data "aws_subnets" "private" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.this.id]
  }

  filter {
    name   = "map-public-ip-on-launch"
    values = ["false"]
  }
}

data "aws_security_group" "ecs_tasks" {
  id = var.ecs_task_security_group_id
}

locals {
  subnet_ids = length(var.subnet_ids) > 0 ? var.subnet_ids : data.aws_subnets.private.ids
}

# ---------------------------------------------------------------------------
# Network
# ---------------------------------------------------------------------------

resource "aws_elasticache_subnet_group" "this" {
  name        = local.name
  description = "Private subnets for ${local.name}"
  subnet_ids  = local.subnet_ids

  lifecycle {
    precondition {
      condition     = length(local.subnet_ids) > 0
      error_message = "No private subnets found in ${var.vpc_id}; pass subnet_ids explicitly."
    }
  }
}

resource "aws_security_group" "redis" {
  name        = local.name
  description = "Redis for rivergrand ${var.stage}: TCP 6379 from the ${var.stage} ECS task SG only"
  vpc_id      = data.aws_vpc.this.id

  tags = {
    Name = local.name
  }

  lifecycle {
    precondition {
      condition     = data.aws_security_group.ecs_tasks.vpc_id == data.aws_vpc.this.id
      error_message = "The ECS task security group must be in ${var.vpc_id}."
    }
  }
}

# Inbound 6379 from this stage's ECS tasks only. No CIDR rules, no 0.0.0.0/0.
resource "aws_vpc_security_group_ingress_rule" "redis_from_ecs" {
  security_group_id            = aws_security_group.redis.id
  description                  = "Redis from ${var.stage} ECS API tasks"
  ip_protocol                  = "tcp"
  from_port                    = 6379
  to_port                      = 6379
  referenced_security_group_id = data.aws_security_group.ecs_tasks.id
}

# ECS tasks need outbound 6379 to the Redis group. Harmless if the task SG
# already allows all egress.
resource "aws_vpc_security_group_egress_rule" "ecs_to_redis" {
  count = var.manage_task_egress ? 1 : 0

  security_group_id            = data.aws_security_group.ecs_tasks.id
  description                  = "API tasks to ${local.name}"
  ip_protocol                  = "tcp"
  from_port                    = 6379
  to_port                      = 6379
  referenced_security_group_id = aws_security_group.redis.id
}

# ---------------------------------------------------------------------------
# Redis
# ---------------------------------------------------------------------------

resource "aws_elasticache_parameter_group" "this" {
  name        = local.name
  family      = "redis7"
  description = "rivergrand ${var.stage}: allkeys-lru, same as local redis:7-alpine"

  parameter {
    name  = "maxmemory-policy"
    value = "allkeys-lru"
  }
}

# ElastiCache AUTH: 16-128 chars, never @ " or /. Alphanumeric only, so the
# value also survives the entrypoint's KEY=value .env / export round trip
# (no #, $, quotes or spaces). 64 alphanumerics is ~380 bits of entropy.
resource "random_password" "auth_token" {
  length      = 64
  special     = false
  min_lower   = 4
  min_upper   = 4
  min_numeric = 4
}

resource "aws_elasticache_replication_group" "this" {
  replication_group_id = local.name
  description          = "RiverGrand API read cache (${var.stage}), non-PHI"

  engine               = "redis"
  engine_version       = var.engine_version
  node_type            = var.node_type
  port                 = 6379
  parameter_group_name = aws_elasticache_parameter_group.this.name

  # Cluster mode disabled: one shard, primary (+ optional replicas).
  num_cache_clusters         = var.num_cache_clusters
  automatic_failover_enabled = var.num_cache_clusters > 1
  multi_az_enabled           = var.multi_az

  subnet_group_name  = aws_elasticache_subnet_group.this.name
  security_group_ids = [aws_security_group.redis.id]

  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  transit_encryption_mode    = "required"
  auth_token                 = random_password.auth_token.result
  auth_token_update_strategy = "ROTATE"

  snapshot_retention_limit   = var.snapshot_retention_limit
  maintenance_window         = var.maintenance_window
  auto_minor_version_upgrade = true
  apply_immediately          = true

  tags = {
    Name = local.name
  }

  lifecycle {
    precondition {
      condition     = !var.multi_az || var.num_cache_clusters >= 2
      error_message = "multi_az requires at least one replica (num_cache_clusters >= 2)."
    }
  }
}
