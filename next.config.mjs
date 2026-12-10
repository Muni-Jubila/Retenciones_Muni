/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // En desarrollo, Next bloquea los recursos /_next/* si el Origin no es local.
  // El túnel de Cloudflare publica el dev server, así que hay que permitirlo.
  // En producción esta opción no tiene efecto.
  allowedDevOrigins: [
    'localhost',
    '127.0.0.1',
    '10.18.3.96',
    'serves-organization-quote-indicated.trycloudflare.com',
    '*.trycloudflare.com',
  ],
  // pdf.js (usado por unpdf) debe ejecutarse en Node: si se empaqueta, falla al
  // resolver sus assets y workers internos. ExcelJS también se usa sólo en el
  // servidor para leer la planilla de liquidación.
  serverExternalPackages: ['unpdf', 'exceljs'],
  experimental: {
    serverActions: {
      // Los oficios en PDF se envían como data URL; 6 MB de PDF equivalen a
      // ~8 MB en base64 más el overhead del formulario.
      bodySizeLimit: '12mb',
    },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
}

export default nextConfig
