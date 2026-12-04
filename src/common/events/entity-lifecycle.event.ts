export class EntityLifecycleEvent {
  constructor(
    public readonly orgId: string,
    public readonly targetObject: string,
    public readonly triggerType: string,
    public readonly record: Record<string, unknown>,
    public readonly context?: Record<string, unknown>,
  ) {}
}
