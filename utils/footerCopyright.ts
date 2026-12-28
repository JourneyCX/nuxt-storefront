// The footer's copyright line. The merchant's own text wins; with none, "© {year} {store name}" (never a made-up name).
export function copyrightLine(text: string | null | undefined, businessName: string | null | undefined, year: number): string {
  const own = String(text ?? '').trim()
  if (own !== '') return own
  const name = String(businessName ?? '').trim()
  return name !== '' ? `© ${year} ${name}` : `© ${year}`
}
