# syntax=docker/dockerfile:1

# ── deps ──────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install

# ── build ─────────────────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# NEXT_PUBLIC_* values are inlined at build time, not read at runtime.
# Leave this empty for the reverse-proxy deployment: the browser must call the
# Frappe API on the same origin as the launcher for the `sid` cookie to be
# shared with /crm and /app.
ARG NEXT_PUBLIC_FRAPPE_BASE_URL=""
ENV NEXT_PUBLIC_FRAPPE_BASE_URL=$NEXT_PUBLIC_FRAPPE_BASE_URL

# Identifiant GA4. Inlined at build time like every NEXT_PUBLIC_* value: setting
# it in the runtime .env alone would silently do nothing.
# Empty = no audience measurement at all, whatever the visitor consents to.
ARG NEXT_PUBLIC_GA_ID=""
ENV NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID

ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ── runtime ───────────────────────────────────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

# `output: "standalone"` emits server.js plus only the node_modules it needs;
# public/ and .next/static are not copied automatically.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Migrations et leur runner. `output: standalone` ne les embarque pas (elles ne
# sont importées par aucun module de l'application), et le service `migrate` du
# docker-compose réutilise cette même image.
COPY --from=builder --chown=nextjs:nodejs /app/migrations ./migrations
COPY --from=builder --chown=nextjs:nodejs /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts/rls-check.mjs ./scripts/rls-check.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts/phase1-check.mjs ./scripts/phase1-check.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts/privacy-check.mjs ./scripts/privacy-check.mjs
# `privacy-check` importe le module TypeScript directement (strip-types) : il lui
# faut la source, absente de la sortie `standalone`.
COPY --from=builder --chown=nextjs:nodejs /app/src/lib/privacy ./src/lib/privacy

# Point de montage des enregistrements des Sessions IA.
#
# Créé ICI et non au démarrage : Docker recopie les droits de ce répertoire
# lorsqu'il initialise le volume nommé. Sans cette ligne, le volume naît
# appartenant à root, et le serveur — qui tourne en `nextjs` — ne peut pas y
# écrire (EACCES au premier envoi d'audio).
RUN mkdir -p /data/sessions /data/documents && chown -R nextjs:nodejs /data

USER nextjs
EXPOSE 3000

# Branché sur /api/health, qui teste réellement PostgreSQL et Frappe.
# L'ancien healthcheck interrogeait /api/credits, qui renvoyait une constante en
# dur : le conteneur était donc `healthy` même service cassé.
HEALTHCHECK --interval=30s --timeout=8s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
