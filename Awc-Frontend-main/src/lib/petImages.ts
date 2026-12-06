import miloImg from '../assets/images/adopt_puppy_milo_1796563430679.jpg';
import chaiImg from '../assets/images/adopt_kitten_chai_1796563431022.jpg';
import brunoImg from '../assets/images/adopt_dog_bruno_1796563431403.jpg';
import nilaImg from '../assets/images/adopt_cat_nila_1796563431454.jpg';

const DEFAULT_PET_IMAGE_MAP: Record<string, string> = {
  adp1: miloImg,
  adp2: chaiImg,
  adp3: brunoImg,
  adp4: nilaImg,
};

export function resolvePetImage(pet: { id?: string; image?: string; species?: string } | null | undefined): string {
  const custom = String(pet?.image || '').trim();
  if (custom) return custom;
  if (pet?.id && DEFAULT_PET_IMAGE_MAP[pet.id]) {
    return DEFAULT_PET_IMAGE_MAP[pet.id];
  }
  const species = String(pet?.species || '').toLowerCase();
  if (species.includes('cat')) return chaiImg;
  return '/assets/images/adoption_care.png';
}
