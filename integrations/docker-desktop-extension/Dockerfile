FROM scratch

LABEL org.opencontainers.image.title="ExecutionInvestigation — Central de Engenharia" \
      org.opencontainers.image.description="Extensão opcional do Docker Desktop para acompanhar desenvolvimento, diagnosticar SBX e gerenciar laboratórios isolados via dev-base CLI." \
      org.opencontainers.image.vendor="ExecutionInvestigation" \
      com.docker.desktop.extension.api.version="0.3.4" \
      com.docker.desktop.extension.icon="https://raw.githubusercontent.com/docker/awesome-compose/master/favicon.ico" \
      com.docker.extension.categories="developer-tools,utility-and-productivity" \
      com.docker.extension.changelog="<p>Evolução v0.3.0: Engineering UI desacoplada, 28 operações em catálogo formal, Central de Desenvolvimento e confinamento de caminhos.</p>" \
      com.docker.extension.publisher-url="https://github.com/docker/extensions-sdk" \
      com.docker.extension.detailed-description="Central de engenharia opcional com componentes compartilhados (engineering-ui) para desenvolvimento, diagnóstico SBX e laboratórios isolados." \
      com.docker.extension.screenshots="[]"

# Contexto de build: integrations/
COPY docker-desktop-extension/metadata.json /metadata.json
COPY docker-desktop-extension/ui/icon.svg /icon.svg
COPY docker-desktop-extension/ui /ui/docker-desktop-extension/ui
COPY docker-desktop-extension/adapters /ui/docker-desktop-extension/adapters
COPY engineering-ui /ui/engineering-ui
COPY docker-desktop-extension/host/ie-labs-bridge.sh /linux/ie-labs-bridge.sh

USER 1000
