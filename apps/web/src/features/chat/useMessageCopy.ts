import { useCallback, useState } from 'react';
import { copyChatMessage } from './chat-presentation';

export function useMessageCopy(beforeCopy: () => void, failed: (message: string) => void, fallback: string) {
  const [copiedMessage, setCopiedMessage] = useState('');
  const copyMessage = useCallback(async (key: string, content: string) => {
    beforeCopy();
    await copyChatMessage(key, content, setCopiedMessage, failed, fallback);
  }, [beforeCopy, failed, fallback]);
  return { copiedMessage, setCopiedMessage, copyMessage };
}
