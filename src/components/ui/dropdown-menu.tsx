"use client";
import React from 'react';
import { useRouter } from 'next/navigation';

interface DropdownMenuProps {
  /** Identifier of the item (e.g., customer or subscription) for which actions are shown. */
  itemId: number;
  /** Base path used to construct navigation URLs. The component will append the selected action (percurso, variante, mapa) to this path. */
  basePath: string;
}

/** Simple dropdown menu used in admin tables to provide row‑specific actions. */
export function DropdownMenu({ itemId, basePath }: DropdownMenuProps) {
  const router = useRouter();

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const action = e.target.value;
    if (!action) return;
    router.push(`${basePath}/${action}`);
  };

  return (
    <select
      aria-label={`Ações para ${itemId}`}
      className="rounded border bg-white px-2 py-1 text-sm"
      defaultValue=""
      onChange={handleChange}
    >
      <option value="" disabled>
        Ações
      </option>
      <option value="percurso">Percurso</option>
      <option value="variante">Variante</option>
      <option value="mapa">Mapa</option>
    </select>
  );
}
