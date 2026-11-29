// Icons: Health Icons (CC0) and Tabler Icons (MIT). See src/assets/icons/CREDITS.md
const files = import.meta.glob('../assets/icons/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const icons: Record<string, string> = {};
for (const [path, svg] of Object.entries(files)) {
  const name = path.split('/').pop()!.replace('.svg', '');
  // Make every icon scale with CSS and inherit the text colour.
  icons[name] = svg
    .replace(/\swidth="\d+"/, '')
    .replace(/\sheight="\d+"/, '')
    .replace(/\sclass="[^"]*"/, '');
}

export type IconName = string;

export function Icon({ name, size = 20, className = '', label }: { name: IconName; size?: number; className?: string; label?: string }) {
  const svg = icons[name];
  if (!svg) return null;
  return (
    <span
      className={`icon ${className}`}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
