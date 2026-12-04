variable "region" {
  description = "AWS region."
  type        = string
  default     = "us-west-2"
}

variable "stage" {
  description = "Deployment stage: testing, staging or production."
  type        = string

  validation {
    condition     = contains(["testing", "staging", "production"], var.stage)
    error_message = "stage must be testing, staging or production."
  }
}

variable "vpc_id" {
  description = "VPC that holds the ECS tasks (rivergrand-vpc)."
  type        = string
  default     = "vpc-0706c7402cae5f76c"
}

variable "subnet_ids" {
  description = "Private subnets for the cache subnet group. Empty = every subnet in vpc_id that does not auto-assign public IPs."
  type        = list(string)
  default     = []
}

variable "ecs_task_security_group_id" {
  description = "Security group of THIS stage's ECS API tasks. The only source allowed to reach 6379."
  type        = string

  validation {
    condition     = can(regex("^sg-[0-9a-f]+$", var.ecs_task_security_group_id))
    error_message = "ecs_task_security_group_id must be a security group id (sg-...)."
  }
}

variable "manage_task_egress" {
  description = "Add an egress rule on the ECS task security group for TCP 6379 to the Redis group."
  type        = bool
  default     = true
}

variable "engine_version" {
  description = "Redis OSS engine version (7.x)."
  type        = string
  default     = "7.1"

  validation {
    condition     = can(regex("^7\\.", var.engine_version))
    error_message = "engine_version must be Redis OSS 7.x."
  }
}

variable "node_type" {
  description = "ElastiCache node type."
  type        = string
}

variable "num_cache_clusters" {
  description = "Nodes in the replication group: 1 = primary only, 2 = primary + 1 replica."
  type        = number

  validation {
    condition     = var.num_cache_clusters >= 1 && var.num_cache_clusters <= 6
    error_message = "num_cache_clusters must be between 1 and 6."
  }
}

variable "multi_az" {
  description = "Place the replica in another AZ with automatic failover (production)."
  type        = bool
  default     = false
}

variable "snapshot_retention_limit" {
  description = "Days of automatic snapshots. 0 = off (this is a cache, not a database)."
  type        = number
  default     = 0
}

variable "maintenance_window" {
  description = "Weekly maintenance window (UTC)."
  type        = string
  default     = "sun:10:00-sun:11:00"
}
