import { useEffect } from 'react';

const site = 'targus';

/**
 * The title of the browser tab while this is on the page, most specific part first:
 * "Build 12 · demo · targus". Parts that have not loaded yet are left out.
 */
export function PageTitle({ parts }: { readonly parts: readonly (string | undefined)[] }): null {
  const title = [...parts, site].filter((part) => part !== undefined).join(' · ');
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
  return null;
}
