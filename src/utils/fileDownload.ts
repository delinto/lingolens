import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('No se pudo convertir el archivo.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves/downloads a data URL (e.g. PNG) seamlessly on both Desktop browsers
 * and Android Capacitor APK (writes to cache & opens native Share/Save sheet).
 */
export async function saveDataUrlFile(
  dataUrl: string,
  filename: string
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    link.click();
    return;
  }

  const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const saved = await Filesystem.writeFile({
    path: filename,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title: filename,
    url: saved.uri,
    dialogTitle: 'Guardar o compartir archivo',
  });
}

/**
 * Saves/downloads a Blob (e.g. ZIP archive) seamlessly on both Desktop browsers
 * and Android Capacitor APK.
 */
export async function saveBlobFile(blob: Blob, filename: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }

  const base64Data = await blobToBase64(blob);
  const saved = await Filesystem.writeFile({
    path: filename,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title: filename,
    url: saved.uri,
    dialogTitle: 'Guardar o compartir ZIP',
  });
}
