import { createHmac } from "node:crypto"

export const hmac = (key: string, text: string) => createHmac("sha256", key).update(text).digest("hex")
