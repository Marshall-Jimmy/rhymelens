/// <reference types="vite/client" />

declare module 'qrcode' {
  const QRCode: {
    toDataURL(text: string, options?: {
      width?: number
      margin?: number
      color?: { dark?: string; light?: string }
    }): Promise<string>
    toBuffer(text: string, options?: {
      width?: number
      margin?: number
      color?: { dark?: string; light?: string }
    }): Promise<Buffer>
  }
  export default QRCode
}
