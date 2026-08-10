import { providerDefinition, type ModelProviderId } from "@shared/providers";

interface Props {
  provider: ModelProviderId;
  className?: string;
  showStatus?: boolean;
  connected?: boolean;
}

export function ProviderIcon({ provider, className = "", showStatus = false, connected = false }: Props) {
  const definition = providerDefinition(provider);
  return (
    <span className={`provider-icon ${className}`.trim()} data-provider={provider} aria-hidden="true">
      <img src={definition.iconPath} alt="" />
      {showStatus && <span className={`provider-status ${connected ? "connected" : "disconnected"}`} />}
    </span>
  );
}
