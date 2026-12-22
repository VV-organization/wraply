import {loadCuratedCatalog} from '@/lib/catalog-server';
import {Spectrum} from '@/components/spectrum';

export const metadata={title:'Подбор скинов CS2 по цвету'};
export default async function DiscoveryPage(){
  const {products}=await loadCuratedCatalog();
  return <div className="home"><header className="discovery-heading">
    <h1>Подбор <em>скинов CS2</em></h1>
  </header><Spectrum products={products}/></div>;
}
