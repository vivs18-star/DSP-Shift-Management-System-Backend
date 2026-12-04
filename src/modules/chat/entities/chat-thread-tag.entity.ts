import { Organization } from '@modules/organization/entities/organization.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { ChatThread } from './chat-thread.entity';

export enum ChatThreadTagKind {
  USER = 'User',
  DSP = 'Dsp',
  CLIENT = 'Client',
  COUNTY = 'County',
}

@Entity({ name: 'chat_thread_tags' })
export class ChatThreadTag {
  @PrimaryColumn({ name: 'thread_id', type: 'uuid' })
  threadId: string;

  @ManyToOne(() => ChatThread, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'thread_id' })
  thread: ChatThread;

  @PrimaryColumn({
    name: 'tag_kind',
    type: 'enum',
    enum: ChatThreadTagKind,
    enumName: 'chat_thread_tag_kind_enum',
  })
  tagKind: ChatThreadTagKind;

  @PrimaryColumn({ name: 'reference_id', type: 'varchar', length: 255 })
  referenceId: string;

  @Column({ name: 'org_id', type: 'uuid' })
  orgId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'org_id' })
  organization: Organization;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
