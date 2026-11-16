import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { ClientMember } from "@/lib/clients/queries";

const initials = (name: string) =>
  name.trim().slice(0, 2).toUpperCase() || "?";

export function MemberAvatars({ members }: { members: ClientMember[] }) {
  return (
    <div className="flex -space-x-2" data-testid="member-avatars">
      {members.map((m) => (
        <Avatar key={m.userId} size="sm" title={m.fullName}>
          <AvatarFallback>{initials(m.fullName)}</AvatarFallback>
        </Avatar>
      ))}
    </div>
  );
}
