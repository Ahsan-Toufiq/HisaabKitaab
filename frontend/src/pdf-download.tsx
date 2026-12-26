import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { fetchPdf } from './api';
import { ErrorNotice } from './ui';

export function PdfDownload({ path, token, filename, label, disabled = false, issue = false }: {
  path: string; token: string; filename: string; label: string; disabled?: boolean; issue?: boolean;
}) {
  const [downloadName,setDownloadName]=useState(filename);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const control = useRef<AbortController | null>(null);
  const saveLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => control.current?.abort(), []);
  useEffect(() => {
    if (!url) return;
    saveLink.current?.click();
    return () => URL.revokeObjectURL(url);
  }, [url]);

  async function prepare() {
    if (busy) return;
    const controller = new AbortController();
    control.current = controller;
    setUrl(''); setBusy(true); setError('');
    try {
      const pdf = await fetchPdf(path, token, issue ? 'POST' : 'GET', controller.signal);
      if (!controller.signal.aborted) {setDownloadName(pdf.filename??filename);setUrl(URL.createObjectURL(pdf.blob));}
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to prepare the PDF.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <div className="pdf-download">
    <button className="button" disabled={disabled || busy} onClick={prepare}><ArrowDownToLine size={16}/>{busy ? 'Preparing…' : label}</button>
    {url && <a ref={saveLink} href={url} download={downloadName}>Save prepared PDF</a>}
    {error && <ErrorNotice message={error}/>}
  </div>;
}
