import { ForbiddenException, Injectable } from '@nestjs/common';
import { Roles } from '@common/constants';
import { ThreadType } from '../entities/chat-thread.entity';

@Injectable()
export class ChatAccessService {
  classifyParticipantCount(count: number): ThreadType | null {
    if (count < 2) return null;
    if (count === 2) return ThreadType.DIRECT;
    return ThreadType.ROOM;
  }

  parseChatRole(roleSlug: string): Roles | null {
    if (roleSlug === (Roles.SUPERADMIN as string)) return Roles.SUPERADMIN;
    if (roleSlug === (Roles.ADMIN as string)) return Roles.ADMIN;
    if (roleSlug === (Roles.DSP as string)) return Roles.DSP;
    if (roleSlug === (Roles.FAMILY as string)) return Roles.FAMILY;
    if (roleSlug === (Roles.RESPONSIBLE_PARTY as string)) {
      return Roles.RESPONSIBLE_PARTY;
    }
    return null;
  }

  /** Responsible Party follows the same chat pairing rules as Family. */
  private chatPairRole(role: Roles): Roles {
    return role === Roles.RESPONSIBLE_PARTY ? Roles.FAMILY : role;
  }

  isPairAllowed(roleA: Roles, roleB: Roles, threadType: ThreadType): boolean {
    const pairA = this.chatPairRole(roleA);
    const pairB = this.chatPairRole(roleB);
    const allowed = new Set<Roles>([
      Roles.SUPERADMIN,
      Roles.ADMIN,
      Roles.DSP,
      Roles.FAMILY,
    ]);
    if (!allowed.has(pairA) || !allowed.has(pairB)) return false;

    // Two DSPs cannot have a direct (1:1) conversation with each other.
    if (pairA === Roles.DSP && pairB === Roles.DSP) {
      return threadType !== ThreadType.DIRECT;
    }

    // Family portal users may only direct-message Admin/SuperAdmin (not DSP or each other).
    if (pairA === Roles.FAMILY || pairB === Roles.FAMILY) {
      const other = pairA === Roles.FAMILY ? pairB : pairA;
      if (other === Roles.FAMILY || other === Roles.DSP) {
        return threadType !== ThreadType.DIRECT;
      }
    }

    return true;
  }

  assertAllPairsAllowed(roles: Roles[], threadType: ThreadType): void {
    for (let i = 0; i < roles.length; i++) {
      for (let j = i + 1; j < roles.length; j++) {
        if (!this.isPairAllowed(roles[i], roles[j], threadType)) {
          throw new ForbiddenException(
            'You are not allowed to create a conversation with these participants',
          );
        }
      }
    }
  }
}
