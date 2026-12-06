import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import orientationData from 'cesium/Build/Cesium/Assets/IAU2006_XYS/IAU2006_XYS_18.json';

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string[] }> }) {
  const asset = (await params).asset.join('/');

  if (asset === 'Assets/Images/ion-credit.png') {
    const logo = await readFile(join(process.cwd(), 'node_modules/cesium/Build/Cesium/Assets/Images/ion-credit.png'));
    return new Response(new Uint8Array(logo), { headers: { 'Content-Type': 'image/png' } });
  }

  if (asset === 'Assets/IAU2006_XYS/IAU2006_XYS_18.json') {
    return Response.json(orientationData);
  }

  return new Response(null, { status: 404 });
}
