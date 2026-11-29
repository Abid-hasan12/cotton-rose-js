export function normalizeWhatsApp(value) {
  if (typeof value !== "string") return null;

  const input = value.trim();
  if (!input) return "";
  if (input.length > 500) return null;

  let digits;
  if (/^[a-z][a-z\d+.-]*:/i.test(input)) {
    let url;
    try {
      url = new URL(input);
    } catch {
      return null;
    }

    const match = url.pathname.match(/^\/(\d+)\/?$/);
    if (url.protocol !== "https:" || url.hostname !== "wa.me" || url.port || !match || url.username || url.password) return null;
    digits = match[1];
  } else {
    if (!/^\+?[\d\s-]+$/.test(input)) return null;
    digits = input.replace(/\D/g, "");
  }

  if (digits.length === 11 && digits.startsWith("01")) digits = `88${digits}`;
  if (!/^\d{7,15}$/.test(digits)) return null;

  return `https://wa.me/${digits}`;
}
