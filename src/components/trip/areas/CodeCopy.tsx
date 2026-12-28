import { UnstyledButton, VisuallyHidden } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Copies also where the clipboard is off limits, as on a server without HTTPS. */
const copyText = async (text: string) => {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  const done = document.execCommand('copy');
  field.remove();
  if (!done) throw new Error('Copying is not allowed');
};

/** A confirmation code that a tap copies. */
export const CodeCopy = ({ code, label, className }: { code: string; label: string; className: string }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <UnstyledButton
      className={className}
      aria-label={t('trip_copy_code', 'Copy the code {{code}}', { code })}
      onClick={() =>
        copyText(code).then(
          () => setCopied(true),
          () => setCopied(false)
        )
      }
    >
      <span>{copied ? t('trip_copied', 'Copied') : label}</span>
      <b>{code}</b>
      {copied ? <IconCheck size={24} aria-hidden /> : <IconCopy size={24} stroke={1.75} aria-hidden />}
      <VisuallyHidden role="status">
        {copied && t('trip_copied', 'Copied')}
      </VisuallyHidden>
    </UnstyledButton>
  );
};
