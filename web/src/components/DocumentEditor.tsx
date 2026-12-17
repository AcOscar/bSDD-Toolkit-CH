import { Modal } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { DocumentForm, documentTitle } from "../forms/DocumentForm";
import { useProject } from "../state/project";
import { useUi } from "../state/ui";
import { closePopup } from "./UnsavedGuard";

/** Modal for creating (and editing) Documents. */
export function DocumentEditor() {
  const { t } = useTranslation();
  const target = useUi((s) => s.documentEditor);
  const documents = useProject((s) => s.doc?.extras.documents ?? []);
  if (!target) return null;
  const close = () => useUi.getState().set({ documentEditor: null });
  const existing = target.guid ? documents.find((x) => x.guid === target.guid) : undefined;
  return (
    <Modal
      opened
      onClose={() => closePopup(close)}
      title={existing ? t("Edit Document: {{name}}", { name: documentTitle(existing) }) : t("New Document")}
      size="xl"
      zIndex={300}
    >
      <DocumentForm
        key={target.guid ?? "new"}
        guid={target.guid}
        onCancel={() => closePopup(close)}
        onDone={(guid, created) => {
          if (created) target.onCreated?.(guid);
          close();
        }}
      />
    </Modal>
  );
}
