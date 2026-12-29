import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  Alert: { alert: vi.fn() },
}));

import { Alert } from '@/lib/alert';

const ROOT = process.cwd();

function sourceFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      result.push(full);
    }
  }
  return result;
}

describe('Alert kullanımı', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('web uyumlu Alert sarmalayıcısı kullanılır; react-native Alert doğrudan içe aktarılmaz', () => {
    const files = [...sourceFiles(join(ROOT, 'app')), ...sourceFiles(join(ROOT, 'components'))];
    const offenders = files
      .filter((file) => /import\s*\{[^}]*\bAlert\b[^}]*\}\s*from\s*['"]react-native['"]/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it('web onayında onay butonunun onPress işleyicisi çalışır', () => {
    const confirm = vi.fn(() => true);
    const alert = vi.fn();
    vi.stubGlobal('window', { confirm, alert });
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    Alert.alert('Kadroyu Tamamla', 'Kadronu tamamlamak istediğine emin misin?', [
      { text: 'Vazgeç', style: 'cancel', onPress: onCancel },
      { text: 'Tamamla', style: 'default', onPress: onConfirm },
    ]);

    expect(confirm).toHaveBeenCalledWith('Kadroyu Tamamla\n\nKadronu tamamlamak istediğine emin misin?');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('web onayı iptal edilince onay işleyicisi çalışmaz', () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('window', { confirm, alert: vi.fn() });
    const onConfirm = vi.fn();

    Alert.alert('Kadroyu Tamamla', 'Emin misin?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Tamamla', style: 'default', onPress: onConfirm },
    ]);

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('tek butonlu uyarı web üzerinde window.alert ile gösterilir', () => {
    const alert = vi.fn();
    vi.stubGlobal('window', { alert, confirm: vi.fn() });
    const onDismiss = vi.fn();

    Alert.alert('Kadron Tamamlandı', 'Kadron kaydedildi.', [{ text: 'Tamam', onPress: onDismiss }]);

    expect(alert).toHaveBeenCalledWith('Kadron Tamamlandı\n\nKadron kaydedildi.');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
