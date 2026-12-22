import { createContext, useContext } from 'react';

// Shared close context consumed by child modal buttons in both Classic and Redesigned shells.
export const SheetCloseContext = createContext(() => {});

export function useSheetClose() {
  return useContext(SheetCloseContext);
}
