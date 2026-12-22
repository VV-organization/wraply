import {getCatalog} from '@/lib/catalog';
import {Spectrum} from '@/components/spectrum';

export const metadata={title:'Подбор скинов CS2 по цвету'};
export default function DiscoveryPage(){
  const {products}=getCatalog();
  return <div className="home"><header className="discovery-heading">
    <h1>Подбор <em>скинов CS2</em></h1>
  </header><Spectrum products={products}/></div>;
}
