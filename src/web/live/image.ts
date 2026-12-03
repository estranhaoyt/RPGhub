/** Lê uma imagem escolhida pelo mestre: devolve os bytes em base64 e as dimensões reais (só no browser). */
export function readImage(file: File): Promise<{ base64: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não consegui ler o ficheiro.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const image = new Image();
      image.onerror = () => reject(new Error('O ficheiro não é uma imagem que o browser consiga abrir (usa PNG, JPEG, WebP ou GIF).'));
      image.onload = () => resolve({ base64: dataUrl.slice(dataUrl.indexOf(',') + 1), width: image.naturalWidth, height: image.naturalHeight });
      image.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
