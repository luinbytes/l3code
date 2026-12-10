import { useGT } from "gt-react-native";

export function SettingsLegalRouteScreen() {
  const gt = useGT();
  return (
    <SettingsLegalDocumentRouteScreen
      documentName={gt({ context: "legal documents page title" })`Legal`}
      documentUrl={LEGAL_URL}
    />
  );
}
