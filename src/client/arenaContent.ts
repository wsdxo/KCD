import type { RuntimeContent } from './runtime.ts';

export function firstKit(preferred: string, content: RuntimeContent): string {
  if (content.kits[preferred]) return preferred;
  return Object.keys(content.kits)[0] ?? 'longsword';
}

export function firstArmor(preferred: string, content: RuntimeContent): string {
  if (content.armors[preferred]) return preferred;
  return Object.keys(content.armors)[0] ?? 'gambeson';
}

export function kitName(id: string, content: RuntimeContent, onlineContent: RuntimeContent): string {
  return content.kits[id]?.name ?? onlineContent.kits[id]?.name ?? id;
}

export function armorName(
  id: string,
  content: RuntimeContent,
  onlineContent: RuntimeContent,
): string {
  return content.armors[id]?.name ?? onlineContent.armors[id]?.name ?? id;
}
