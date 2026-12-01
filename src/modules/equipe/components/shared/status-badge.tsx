import { Badge } from "@/components/ui/badge";

type StatusBadgeProps = {
  ativo: boolean;
};

export function StatusBadge({ ativo }: StatusBadgeProps) {
  return (
    <output aria-label={ativo ? "Status: Ativo" : "Status: Inativo"}>
      <Badge variant={ativo ? "success" : "secondary"} dot>
        {ativo ? "Ativo" : "Inativo"}
      </Badge>
    </output>
  );
}
