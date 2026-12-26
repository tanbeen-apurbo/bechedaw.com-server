import { ObjectId, type WithId } from 'mongodb';
import { auth } from '../src/config/auth.ts';
import { connectToMongoDB, disconnectFromMongoDB } from '../src/config/db.ts';
import { categoriesCollection, slugify } from '../src/modules/categories/category.model.ts';
import { listingsCollection, type ListingCondition, type ListingDocument } from '../src/modules/listings/listing.model.ts';
import { notificationsCollection } from '../src/modules/notifications/notification.model.ts';
import { ordersCollection, type OrderDocument } from '../src/modules/orders/order.model.ts';
import { paymentsCollection, type PaymentDocument } from '../src/modules/payments/payment.model.ts';
import { reviewsCollection, type ReviewDocument } from '../src/modules/reviews/review.model.ts';
import { sellerApplicationsCollection } from '../src/modules/sellerApplications/sellerApplication.model.ts';
import {
  usersCollection,
  type SellerStatus,
  type UserDocument,
  type UserRole,
} from '../src/modules/users/user.model.ts';

const authApi = auth.api as unknown as {
  signUpEmail: (input: { body: Record<string, unknown> }) => Promise<{
    user: { id: string };
  }>;
};

const DAY = 24 * 60 * 60 * 1000;
const now = new Date();
function daysAgo(days: number, hoursOffset = 0): Date {
  return new Date(now.getTime() - days * DAY + hoursOffset * 60 * 60 * 1000);
}

const unsplash = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;

interface SeedAccount {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  sellerStatus: SellerStatus | null;
  phone: string;
  address: string;
  businessName?: string;
  businessDescription?: string;
}

const accounts: SeedAccount[] = [
  {
    name: 'Bechedaw Admin',
    email: 'admin@bechedaw.com',
    password: 'Admin@123',
    role: 'admin',
    sellerStatus: null,
    phone: '+8801700000001',
    address: 'Bechedaw HQ, Gulshan 1, Dhaka 1212',
  },
  {
    name: 'Ayesha Rahman',
    email: 'buyer@bechedaw.com',
    password: 'Buyer@123',
    role: 'user',
    sellerStatus: null,
    phone: '+8801712345678',
    address: 'House 12, Road 5, Dhanmondi, Dhaka 1205',
  },
  {
    name: 'Rakib Hasan',
    email: 'seller@bechedaw.com',
    password: 'Seller@123',
    role: 'seller',
    sellerStatus: 'approved',
    phone: '+8801812345678',
    address: 'Shop 42, Bashundhara City, Panthapath, Dhaka 1205',
    businessName: 'Dhaka Gadget Hub',
    businessDescription:
      'Trusted seller of smartphones, laptops, headphones, cameras and gadgets in Dhaka since 2019. Every item is inspected before handover.',
  },
  {
    name: 'Imran Chowdhury',
    email: 'seller.books@bechedaw.com',
    password: 'Seller@123',
    role: 'seller',
    sellerStatus: 'approved',
    phone: '+8801912345678',
    address: 'Nandan Kanan Road, Chattogram 4000',
    businessName: 'Chittagong Book Depot',
    businessDescription:
      'New and pre-loved books, academic guides, boxed sets and musical instruments with careful packaging across Bangladesh.',
  },
  {
    name: 'Farzana Akter',
    email: 'seller.style@bechedaw.com',
    password: 'Seller@123',
    role: 'seller',
    sellerStatus: 'approved',
    phone: '+8801612345678',
    address: 'Zindabazar, Sylhet 3100',
    businessName: 'Sylhet Style Bazaar',
    businessDescription:
      'Handpicked fashion, home decor and pre-owned furniture from Sylhet. Quality checked and delivered nationwide.',
  },
  {
    name: 'Nusrat Jahan',
    email: 'pending.seller@bechedaw.com',
    password: 'Seller@123',
    role: 'seller',
    sellerStatus: 'pending',
    phone: '+8801512345678',
    address: 'Uttara Sector 7, Dhaka 1230',
    businessName: 'Nusrat Fashion House',
    businessDescription: 'Women’s fashion and handmade jewellery from Uttara, Dhaka.',
  },
  {
    name: 'Tanvir Ahmed',
    email: 'applicant@bechedaw.com',
    password: 'Buyer@123',
    role: 'user',
    sellerStatus: null,
    phone: '+8801312345678',
    address: 'Mirpur DOHS, Dhaka 1216',
  },
];

interface SeedCategory {
  name: string;
  description: string;
  image: string;
}

const categorySeeds: SeedCategory[] = [
  {
    name: 'Mobile Phones',
    description: 'Smartphones, feature phones and mobile accessories from verified sellers.',
    image: unsplash('photo-1511707171634-5f897ff02aa9'),
  },
  {
    name: 'Laptops & Computers',
    description: 'Laptops, desktops, monitors and computer peripherals for work, study and gaming.',
    image: unsplash('photo-1496181133206-80ce9b88a853'),
  },
  {
    name: 'Electronics',
    description: 'Headphones, cameras, TVs, smart wearables and everyday gadgets.',
    image: unsplash('photo-1505740420928-5e560c06d30e'),
  },
  {
    name: 'Vehicles',
    description: 'Motorcycles, bicycles and vehicle parts listed by local sellers.',
    image: unsplash('photo-1558981806-ec527fa84c39'),
  },
  {
    name: 'Furniture & Home',
    description: 'Sofas, dining sets, desks and home decor for every budget.',
    image: unsplash('photo-1555041469-a586c61ea9bc'),
  },
  {
    name: 'Fashion & Beauty',
    description: 'Clothing, traditional wear, accessories and beauty essentials.',
    image: unsplash('photo-1441986300917-64674bd600d8'),
  },
  {
    name: 'Books & Education',
    description: 'Academic guides, novels, boxed sets and stationery.',
    image: unsplash('photo-1512820790803-83ca734da794'),
  },
  {
    name: 'Sports & Hobbies',
    description: 'Musical instruments, cricket gear, camping equipment and outdoor hobbies.',
    image: unsplash('photo-1510915361894-db8b60106cb1'),
  },
  {
    name: 'Property',
    description: 'Apartments and homes listed for sale by verified owners.',
    image: unsplash('photo-1502672260266-1c1ef2d93688'),
  },
];

interface SeedAccountRefs {
  admin: WithId<UserDocument>;
  buyer: WithId<UserDocument>;
  seller: WithId<UserDocument>;
  sellerBooks: WithId<UserDocument>;
  sellerStyle: WithId<UserDocument>;
  pendingSeller: WithId<UserDocument>;
  applicant: WithId<UserDocument>;
}

async function ensureAccount(account: SeedAccount): Promise<WithId<UserDocument>> {
  const email = account.email.toLowerCase();
  let doc = await usersCollection.findOne({ email });
  if (!doc) {
    try {
      const result = await authApi.signUpEmail({
        body: {
          name: account.name,
          email,
          password: account.password,
          role: account.role,
          sellerStatus: account.sellerStatus,
        },
      });
      const _id = new ObjectId(result.user.id);
      await usersCollection.updateOne(
        { _id },
        {
          $set: {
            name: account.name,
            email,
            role: account.role,
            sellerStatus: account.sellerStatus,
            image: null,
            phone: account.phone,
            address: account.address,
            businessName: account.businessName ?? '',
            businessDescription: account.businessDescription ?? '',
            isBanned: false,
            emailVerified: true,
            wishlist: [],
            updatedAt: now,
          },
          $setOnInsert: { createdAt: now },
        },
      );
    } catch (error) {
      console.error(
        `Could not create seed account ${email}:`,
        error instanceof Error ? error.message : error,
      );
    }
    doc = await usersCollection.findOne({ email });
  } else {
    // Keep seed accounts in the documented state without touching credentials.
    await usersCollection.updateOne(
      { _id: doc._id },
      {
        $set: {
          name: account.name,
          role: account.role,
          sellerStatus: account.sellerStatus,
          phone: doc.phone || account.phone,
          address: doc.address || account.address,
          businessName: account.businessName ?? doc.businessName ?? '',
          businessDescription: account.businessDescription ?? doc.businessDescription ?? '',
          isBanned: false,
          emailVerified: true,
          updatedAt: now,
        },
      },
    );
    doc = await usersCollection.findOne({ email });
  }
  if (!doc) throw new Error(`Seed account ${email} could not be created.`);
  return doc;
}

async function ensureCategories() {
  const map = new Map<string, ObjectId>();
  for (const seed of categorySeeds) {
    const slug = slugify(seed.name);
    const doc = await categoriesCollection.findOneAndUpdate(
      { slug },
      {
        $set: {
          name: seed.name,
          description: seed.description,
          image: seed.image,
          isActive: true,
          updatedAt: now,
        },
        $setOnInsert: { _id: new ObjectId(), slug, createdAt: now },
      },
      { upsert: true, returnDocument: 'after' },
    );
    if (doc?._id) map.set(slug, doc._id);
  }
  return map;
}

interface SeedListing {
  seedKey: string;
  title: string;
  description: string;
  images: string[];
  price: number;
  categorySlug: string;
  condition: ListingCondition;
  location: string;
  sellerKey: keyof Pick<SeedAccountRefs, 'seller' | 'sellerBooks' | 'sellerStyle'>;
  status?: 'pending' | 'approved' | 'active' | 'sold' | 'rejected';
  isFeatured?: boolean;
  views: number;
  daysOld: number;
  rejectionReason?: string | null;
  soldAt?: Date | null;
}

const listingSeeds: SeedListing[] = [
  // Mobile Phones
  {
    seedKey: 'active-iphone-13',
    title: 'iPhone 13 128GB Midnight',
    description:
      'Excellent condition iPhone 13 with 128GB storage in Midnight colour. Battery health 89%, includes original box, lightning cable and a clear protective case. No scratches on the screen and Face ID works perfectly. Inspected by Dhaka Gadget Hub before listing.',
    images: [
      unsplash('photo-1592750475338-74b7b21085ab'),
      unsplash('photo-1511707171634-5f897ff02aa9'),
    ],
    price: 52000,
    categorySlug: 'mobile-phones',
    condition: 'like-new',
    location: 'Dhaka',
    sellerKey: 'seller',
    isFeatured: true,
    views: 428,
    daysOld: 3,
  },
  {
    seedKey: 'active-galaxy-a54',
    title: 'Samsung Galaxy A54 5G 256GB',
    description:
      'Well cared for Samsung Galaxy A54 5G with 256GB storage and 8GB RAM. Dual SIM, 120Hz Super AMOLED display and a 50MP camera. Minor scuff on the frame, screen is flawless. Comes with a 25W fast charger and silicone case.',
    images: [unsplash('photo-1610945415295-d9bbf067e59c')],
    price: 38000,
    categorySlug: 'mobile-phones',
    condition: 'used',
    location: 'Chattogram',
    sellerKey: 'seller',
    views: 260,
    daysOld: 8,
  },
  {
    seedKey: 'active-redmi-note-12',
    title: 'Xiaomi Redmi Note 12 128GB',
    description:
      'Brand new sealed Xiaomi Redmi Note 12 with 6GB RAM and 128GB storage. Official warranty card included. 5000mAh battery and 33W fast charging out of the box. Ideal daily phone under 20,000 taka.',
    images: [unsplash('photo-1511707171634-5f897ff02aa9')],
    price: 19500,
    categorySlug: 'mobile-phones',
    condition: 'new',
    location: 'Dhaka',
    sellerKey: 'seller',
    views: 512,
    daysOld: 1,
  },
  // Laptops & Computers
  {
    seedKey: 'active-dell-inspiron',
    title: 'Dell Inspiron 15 Core i5 11th Gen',
    description:
      'Dell Inspiron 15 laptop with Intel Core i5 11th generation processor, 8GB DDR4 RAM and 512GB NVMe SSD. 15.6 inch Full HD display, backlit keyboard and Windows 11 installed. Great for students and office work. Charger included.',
    images: [unsplash('photo-1496181133206-80ce9b88a853')],
    price: 58000,
    categorySlug: 'laptops-computers',
    condition: 'used',
    location: 'Dhaka',
    sellerKey: 'seller',
    isFeatured: true,
    views: 389,
    daysOld: 5,
  },
  {
    seedKey: 'active-macbook-air-m1',
    title: 'Apple MacBook Air M1 8GB/256GB',
    description:
      'MacBook Air M1 in excellent condition with 8GB unified memory and 256GB SSD. Cycle count under 120, battery health 94%. Space Grey finish with original 30W USB-C charger. Perfect for students, designers and remote work.',
    images: [unsplash('photo-1517336714731-489689fd1ca8')],
    price: 82000,
    categorySlug: 'laptops-computers',
    condition: 'like-new',
    location: 'Dhaka',
    sellerKey: 'seller',
    views: 640,
    daysOld: 2,
  },
  {
    seedKey: 'active-hp-pavilion-gaming',
    title: 'HP Pavilion Gaming Laptop GTX 1650',
    description:
      'HP Pavilion gaming laptop with Ryzen 5 processor, 16GB RAM, 512GB SSD and NVIDIA GTX 1650 graphics. Handles Valorant, FIFA and editing software smoothly. Cooling fans recently serviced and thermal paste replaced.',
    images: [unsplash('photo-1603302576837-37561b2e2302')],
    price: 65000,
    categorySlug: 'laptops-computers',
    condition: 'used',
    location: 'Sylhet',
    sellerKey: 'seller',
    views: 298,
    daysOld: 11,
  },
  // Electronics
  {
    seedKey: 'active-sony-wh1000xm4',
    title: 'Sony WH-1000XM4 Noise Cancelling Headphones',
    description:
      'Sony WH-1000XM4 wireless noise cancelling headphones in black. Industry leading noise cancellation, 30 hour battery life and multipoint Bluetooth. Earpads are clean and fresh, includes carrying case and audio cable.',
    images: [unsplash('photo-1505740420928-5e560c06d30e')],
    price: 24000,
    categorySlug: 'electronics',
    condition: 'used',
    location: 'Dhaka',
    sellerKey: 'seller',
    isFeatured: true,
    views: 455,
    daysOld: 4,
  },
  {
    seedKey: 'active-canon-200d',
    title: 'Canon EOS 200D DSLR with 18-55mm Lens',
    description:
      'Canon EOS 200D DSLR camera with kit 18-55mm STM lens. 24MP APS-C sensor, flip screen and Wi-Fi transfer. Shutter count about 8,500. Includes original battery, charger, strap and a 32GB memory card. Ideal for beginners and content creators.',
    images: [unsplash('photo-1516035069371-29a1b244cc32')],
    price: 42000,
    categorySlug: 'electronics',
    condition: 'used',
    location: 'Chattogram',
    sellerKey: 'sellerBooks',
    views: 214,
    daysOld: 9,
  },
  {
    seedKey: 'active-mi-band-8',
    title: 'Xiaomi Smart Band 8',
    description:
      'Brand new Xiaomi Smart Band 8 with AMOLED display, 16 day battery life and heart rate monitoring. Comes with black strap and magnetic charger in sealed retail packaging. Budget friendly fitness tracker under 5,000 taka.',
    images: [unsplash('photo-1575311373937-040b8e1fd5b6')],
    price: 4200,
    categorySlug: 'electronics',
    condition: 'new',
    location: 'Dhaka',
    sellerKey: 'seller',
    views: 330,
    daysOld: 6,
  },
  {
    seedKey: 'active-samsung-tv-43',
    title: 'Samsung 43 inch Smart LED TV',
    description:
      'Samsung 43 inch Full HD Smart LED TV with built-in Wi-Fi, Netflix and YouTube apps. Remote control and wall mount bracket included. Screen has no dead pixels. Upgrading to a larger TV so selling at a fair price.',
    images: [unsplash('photo-1593359677879-a4bb92f829d1')],
    price: 36000,
    categorySlug: 'electronics',
    condition: 'used',
    location: 'Khulna',
    sellerKey: 'seller',
    views: 176,
    daysOld: 14,
  },
  // Vehicles
  {
    seedKey: 'active-honda-hornet',
    title: 'Honda CB Hornet 160R 2019',
    description:
      'Honda CB Hornet 160R 2019 model in great mechanical condition. Single owner, all papers clear and tax token up to date. New tyres and recently serviced engine. Ideal commuter bike with sporty styling.',
    images: [unsplash('photo-1558981806-ec527fa84c39')],
    price: 95000,
    categorySlug: 'vehicles',
    condition: 'used',
    location: 'Dhaka',
    sellerKey: 'seller',
    isFeatured: true,
    views: 521,
    daysOld: 7,
  },
  {
    seedKey: 'active-hero-bicycle',
    title: 'Hero Sprint Pro 26T Bicycle',
    description:
      'Hero Sprint Pro 26T mountain bicycle with 21 speed Shimano gears and front suspension. Recently tuned with new brake pads and chain. Lightweight alloy frame suitable for daily commuting and weekend rides.',
    images: [unsplash('photo-1485965120184-e220f721d03e')],
    price: 15500,
    categorySlug: 'vehicles',
    condition: 'used',
    location: 'Rajshahi',
    sellerKey: 'sellerBooks',
    views: 143,
    daysOld: 16,
  },
  // Furniture & Home
  {
    seedKey: 'active-dining-table-set',
    title: '6-Seater Wooden Dining Table Set',
    description:
      'Solid segun wood 6-seater dining table with six cushioned chairs. Hand-polished finish with minimal signs of use. Glass top included. Pickup from Sylhet or delivery can be arranged at buyer expense.',
    images: [unsplash('photo-1617806118233-18e1de247200')],
    price: 28000,
    categorySlug: 'furniture-home',
    condition: 'used',
    location: 'Sylhet',
    sellerKey: 'sellerStyle',
    isFeatured: true,
    views: 267,
    daysOld: 5,
  },
  {
    seedKey: 'active-l-shape-sofa',
    title: 'L-Shape Fabric Sofa (3+2 Seater)',
    description:
      'Comfortable L-shape fabric sofa in charcoal grey. High density foam cushions with a sturdy wooden frame. Covers are removable and washable. One year old and in very good condition from a pet free home.',
    images: [unsplash('photo-1555041469-a586c61ea9bc')],
    price: 32000,
    categorySlug: 'furniture-home',
    condition: 'used',
    location: 'Dhaka',
    sellerKey: 'sellerStyle',
    views: 198,
    daysOld: 10,
  },
  {
    seedKey: 'active-study-desk',
    title: 'Study Desk with Bookshelf',
    description:
      'Compact engineered wood study desk with attached bookshelf and drawer. White and oak finish, easy to assemble. Ideal for students and small home offices. Almost new, bought three months ago.',
    images: [unsplash('photo-1518455027359-f3f8164ba6bd')],
    price: 7500,
    categorySlug: 'furniture-home',
    condition: 'like-new',
    location: 'Sylhet',
    sellerKey: 'sellerStyle',
    views: 154,
    daysOld: 12,
  },
  // Fashion & Beauty
  {
    seedKey: 'active-jamdani-saree',
    title: 'Authentic Jamdani Saree (Half Silk)',
    description:
      'Handwoven half silk Jamdani saree in navy blue with silver zari motifs. Comes with matching blouse piece. Lightweight and comfortable for weddings, Eid and festive occasions. Direct from a Sylhet weaver.',
    images: [unsplash('photo-1610030469983-98e550d6193c')],
    price: 6500,
    categorySlug: 'fashion-beauty',
    condition: 'new',
    location: 'Dhaka',
    sellerKey: 'sellerStyle',
    isFeatured: true,
    views: 376,
    daysOld: 2,
  },
  {
    seedKey: 'active-cotton-panjabi',
    title: "Men's Premium Cotton Panjabi",
    description:
      'Soft premium cotton panjabi in off-white with subtle embroidery on the collar and placket. Regular fit, size L (chest 42 inch). Brand new without tags, perfect for Eid, Pohela Boishakh and family gatherings.',
    images: [unsplash('photo-1441986300917-64674bd600d8')],
    price: 1850,
    categorySlug: 'fashion-beauty',
    condition: 'new',
    location: 'Sylhet',
    sellerKey: 'sellerStyle',
    views: 221,
    daysOld: 4,
  },
  {
    seedKey: 'active-leather-wallet',
    title: 'Handcrafted Leather Wallet',
    description:
      'Handcrafted genuine leather bi-fold wallet in brown with eight card slots and a coin pocket. Durable stitching and RFID lining. Brand new in a gift box, a great affordable gift under 2,000 taka.',
    images: [unsplash('photo-1627123424574-724758594e93')],
    price: 1200,
    categorySlug: 'fashion-beauty',
    condition: 'new',
    location: 'Dhaka',
    sellerKey: 'sellerStyle',
    views: 132,
    daysOld: 9,
  },
  // Books & Education
  {
    seedKey: 'active-hsc-physics-guide',
    title: 'HSC Physics 1st & 2nd Paper Guide Set',
    description:
      'Complete HSC Physics 1st and 2nd paper guide books with practice questions and previous board solutions. Clean pages with light highlighting in two chapters. Covers the full syllabus for science students.',
    images: [unsplash('photo-1544947950-fa07a98d237f')],
    price: 850,
    categorySlug: 'books-education',
    condition: 'used',
    location: 'Chattogram',
    sellerKey: 'sellerBooks',
    views: 188,
    daysOld: 3,
  },
  {
    seedKey: 'active-sherlock-holmes',
    title: 'Complete Sherlock Holmes Collection (Hardcover)',
    description:
      'Hardcover collector edition containing all four Sherlock Holmes novels and fifty-six short stories. Beautiful binding, no torn or missing pages. A must-have for mystery lovers and a wonderful gift.',
    images: [unsplash('photo-1512820790803-83ca734da794')],
    price: 1800,
    categorySlug: 'books-education',
    condition: 'like-new',
    location: 'Chattogram',
    sellerKey: 'sellerBooks',
    views: 244,
    daysOld: 6,
  },
  {
    seedKey: 'active-math-book-bundle',
    title: 'Class 9-10 Higher Math & General Math Bundle',
    description:
      'Bundle of Class 9-10 Higher Mathematics and General Mathematics textbooks following the national curriculum. Both books are in good condition with neat notes in the margins. Perfect for SSC candidates.',
    images: [unsplash('photo-1543002588-bfa74002ed7e')],
    price: 1200,
    categorySlug: 'books-education',
    condition: 'used',
    location: 'Chattogram',
    sellerKey: 'sellerBooks',
    views: 161,
    daysOld: 13,
  },
  // Sports & Hobbies
  {
    seedKey: 'active-yamaha-f310-guitar',
    title: 'Yamaha F310 Acoustic Guitar',
    description:
      'Yamaha F310 full size acoustic guitar with spruce top and rosewood fretboard. Warm balanced tone, action recently lowered by a luthier. Comes with padded gig bag, extra strings and three picks.',
    images: [unsplash('photo-1510915361894-db8b60106cb1')],
    price: 14500,
    categorySlug: 'sports-hobbies',
    condition: 'used',
    location: 'Chattogram',
    sellerKey: 'sellerBooks',
    isFeatured: true,
    views: 312,
    daysOld: 8,
  },
  {
    seedKey: 'active-cricket-bat',
    title: 'Grade 1 English Willow Cricket Bat',
    description:
      'Grade 1 English willow cricket bat, 2.9 lbs weight with a full cane handle. Knocked in and used in a few practice sessions only. Rounded edges and a large sweet spot for power hitting.',
    images: [unsplash('photo-1531415074968-036ba1b575da')],
    price: 12000,
    categorySlug: 'sports-hobbies',
    condition: 'used',
    location: 'Dhaka',
    sellerKey: 'sellerBooks',
    views: 117,
    daysOld: 15,
  },
  {
    seedKey: 'active-camping-tent',
    title: '4-Person Waterproof Camping Tent',
    description:
      'Brand new 4-person dome camping tent with waterproof 190T polyester fabric and fiberglass poles. Quick setup in five minutes with carry bag, pegs and ropes included. Great for Cox’s Bazar and Sajek trips.',
    images: [unsplash('photo-1504280390367-361c6d9f38f4')],
    price: 5500,
    categorySlug: 'sports-hobbies',
    condition: 'new',
    location: 'Sylhet',
    sellerKey: 'seller',
    views: 173,
    daysOld: 5,
  },
  // Property
  {
    seedKey: 'active-bashundhara-flat',
    title: '2 Bedroom Ready Flat in Bashundhara R/A',
    description:
      'Semi-furnished 2 bedroom apartment of 1,150 sq ft on the 5th floor in Bashundhara R/A, Block C. South facing with balcony, lift, generator backup and 24/7 security. All documents clear and ready for handover.',
    images: [unsplash('photo-1522708323590-d24dbb6b0267')],
    price: 7800000,
    categorySlug: 'property',
    condition: 'used',
    location: 'Dhaka',
    sellerKey: 'sellerStyle',
    views: 205,
    daysOld: 18,
  },
  // Pending moderation example
  {
    seedKey: 'pending-ps5-slim',
    title: 'Sony PlayStation 5 Slim Digital Edition',
    description:
      'Sealed PlayStation 5 Slim Digital Edition with one DualSense controller. Bought from abroad, warranty not applicable locally. Listing is pending admin review before it becomes visible to buyers.',
    images: [unsplash('photo-1606813907291-d86efa9b94db')],
    price: 68000,
    categorySlug: 'electronics',
    condition: 'new',
    location: 'Dhaka',
    sellerKey: 'seller',
    status: 'pending',
    views: 0,
    daysOld: 0,
  },
];

async function ensureListings(
  refs: SeedAccountRefs,
  categories: Map<string, ObjectId>,
): Promise<Map<string, WithId<ListingDocument>>> {
  const map = new Map<string, WithId<ListingDocument>>();
  for (const seed of listingSeeds) {
    const existing = await listingsCollection.findOne({ seedKey: seed.seedKey });
    if (existing) {
      map.set(seed.seedKey, existing);
      continue;
    }
    const categoryId = categories.get(seed.categorySlug);
    if (!categoryId) throw new Error(`Seed category missing: ${seed.categorySlug}`);
    const createdAt = daysAgo(seed.daysOld, -2);
    const doc: ListingDocument = {
      _id: new ObjectId(),
      seedKey: seed.seedKey,
      title: seed.title,
      description: seed.description,
      images: seed.images,
      price: seed.price,
      categoryId,
      condition: seed.condition,
      location: seed.location,
      sellerId: refs[seed.sellerKey]._id,
      status: seed.status ?? 'active',
      isFeatured: Boolean(seed.isFeatured),
      views: seed.views,
      rejectionReason: seed.rejectionReason ?? null,
      isDeleted: false,
      soldAt: seed.soldAt ?? null,
      createdAt,
      updatedAt: createdAt,
    } as ListingDocument;
    await listingsCollection.insertOne(doc);
    map.set(seed.seedKey, doc as WithId<ListingDocument>);
  }
  return map;
}

interface SeedOrderInput {
  index: number;
  listingKey: string;
  title: string;
  description: string;
  image: string;
  price: number;
  categorySlug: string;
  condition: ListingCondition;
  location: string;
  sellerKey: 'seller' | 'sellerBooks' | 'sellerStyle';
  daysAgoPaid: number;
  status: 'delivered' | 'confirmed';
  review?: { rating: number; comment: string };
}

const soldListings: SeedOrderInput[] = [
  {
    index: 1,
    listingKey: 'sold-anker-q30',
    title: 'Anker Soundcore Life Q30 Headphones',
    description: 'Anker Soundcore Life Q30 hybrid active noise cancelling headphones with 40 hour battery life.',
    image: unsplash('photo-1505740420928-5e560c06d30e'),
    price: 6500,
    categorySlug: 'electronics',
    condition: 'like-new',
    location: 'Dhaka',
    sellerKey: 'seller',
    daysAgoPaid: 62,
    status: 'delivered',
    review: {
      rating: 5,
      comment:
        'The headphones arrived exactly as described and the sound quality is fantastic. Smooth checkout and fast delivery!',
    },
  },
  {
    index: 2,
    listingKey: 'sold-wings-of-fire',
    title: 'Wings of Fire Boxed Set (8 Books)',
    description: 'Complete eight book Wings of Fire paperback boxed set in good reading condition.',
    image: unsplash('photo-1544947950-fa07a98d237f'),
    price: 2800,
    categorySlug: 'books-education',
    condition: 'used',
    location: 'Chattogram',
    sellerKey: 'sellerBooks',
    daysAgoPaid: 36,
    status: 'delivered',
    review: {
      rating: 4,
      comment:
        'Great collection in wonderful condition. Delivery took a little longer than expected but the seller kept me updated throughout.',
    },
  },
  {
    index: 3,
    listingKey: 'sold-leather-journal',
    title: 'Handmade Leather Journal',
    description: 'Handmade vintage leather journal with 200 blank cotton pages and a wrap-around strap.',
    image: unsplash('photo-1544816155-12df9643f363'),
    price: 1500,
    categorySlug: 'books-education',
    condition: 'new',
    location: 'Sylhet',
    sellerKey: 'sellerStyle',
    daysAgoPaid: 3,
    status: 'confirmed',
  },
  {
    index: 4,
    listingKey: 'sold-teak-coffee-table',
    title: 'Teak Wood Coffee Table',
    description: 'Solid teak wood coffee table with a lower shelf, hand polished in a warm honey finish.',
    image: unsplash('photo-1533090481720-856c6e3c1fdc'),
    price: 9500,
    categorySlug: 'furniture-home',
    condition: 'like-new',
    location: 'Sylhet',
    sellerKey: 'sellerStyle',
    daysAgoPaid: 20,
    status: 'delivered',
    review: {
      rating: 5,
      comment:
        'Beautiful craftsmanship and the table looks brand new. The seller was very responsive and packed it carefully for delivery.',
    },
  },
  {
    index: 5,
    listingKey: 'sold-bt-speaker',
    title: 'Portable Bluetooth Speaker 20W',
    description: 'Portable 20W Bluetooth speaker with deep bass, IPX6 water resistance and 12 hour playtime.',
    image: unsplash('photo-1608043152269-423dbba4e7e1'),
    price: 3200,
    categorySlug: 'electronics',
    condition: 'new',
    location: 'Dhaka',
    sellerKey: 'seller',
    daysAgoPaid: 2,
    status: 'confirmed',
  },
];

async function ensureSoldOrdersAndReviews(
  refs: SeedAccountRefs,
  categories: Map<string, ObjectId>,
) {
  for (const item of soldListings) {
    const categoryId = categories.get(item.categorySlug);
    if (!categoryId) throw new Error(`Seed category missing: ${item.categorySlug}`);
    const seller = refs[item.sellerKey];
    const paidAt = daysAgo(item.daysAgoPaid, 1);
    const createdAt = daysAgo(item.daysAgoPaid, 0);
    const shippedAt = new Date(paidAt.getTime() + 1 * DAY);
    const deliveredAt = item.status === 'delivered' ? new Date(paidAt.getTime() + 3 * DAY) : null;

    let listing = await listingsCollection.findOne({ seedKey: item.listingKey });
    if (!listing) {
      const doc: ListingDocument = {
        _id: new ObjectId(),
        seedKey: item.listingKey,
        title: item.title,
        description: item.description,
        images: [item.image],
        price: item.price,
        categoryId,
        condition: item.condition,
        location: item.location,
        sellerId: seller._id,
        status: 'sold',
        isFeatured: false,
        views: 180 + item.index * 33,
        rejectionReason: null,
        isDeleted: false,
        soldAt: paidAt,
        createdAt: new Date(createdAt.getTime() - 4 * DAY),
        updatedAt: deliveredAt ?? paidAt,
      } as ListingDocument;
      await listingsCollection.insertOne(doc);
      listing = doc;
    }

    const orderNumber = `ORD-SEED-${String(item.index).padStart(4, '0')}`;
    const transactionId = `PAY-SEED-${String(item.index).padStart(4, '0')}`;
    let order = await ordersCollection.findOne({ orderNumber });
    if (!order) {
      const orderDoc: OrderDocument = {
        _id: new ObjectId(),
        orderNumber,
        buyerId: refs.buyer._id,
        sellerId: seller._id,
        listingId: listing._id,
        listingSnapshot: {
          title: item.title,
          image: item.image,
          price: item.price,
          condition: item.condition,
          location: item.location,
          categoryName: categorySeeds.find((category) => slugify(category.name) === item.categorySlug)?.name ?? null,
        },
        amount: item.price,
        currency: 'BDT',
        status: item.status,
        paymentStatus: 'paid',
        shippingAddress: 'House 12, Road 5, Dhanmondi, Dhaka 1205',
        shippingPhone: '+8801712345678',
        stripeSessionId: null,
        transactionId,
        paidAt,
        shippedAt: item.status === 'delivered' ? shippedAt : null,
        deliveredAt,
        cancelledAt: null,
        refundedAt: null,
        createdAt,
        updatedAt: deliveredAt ?? paidAt,
      };
      await ordersCollection.insertOne(orderDoc);
      order = orderDoc;
    }

    const paymentExists = await paymentsCollection.findOne({ transactionId });
    if (!paymentExists) {
      const paymentDoc: PaymentDocument = {
        _id: new ObjectId(),
        orderId: order._id,
        transactionId,
        stripeSessionId: null,
        stripePaymentIntentId: null,
        amount: item.price,
        currency: 'BDT',
        method: 'stripe',
        status: 'paid',
        gatewayResponse: { seeded: true, note: 'Seed payment record for demonstration data' },
        paidAt,
        refundedAt: null,
        createdAt,
        updatedAt: paidAt,
      };
      await paymentsCollection.insertOne(paymentDoc);
    }

    if (item.review) {
      const existingReview = await reviewsCollection.findOne({ orderId: order._id });
      if (!existingReview) {
        const reviewedAt = new Date((deliveredAt ?? paidAt).getTime() + 1 * DAY);
        const reviewDoc: ReviewDocument = {
          _id: new ObjectId(),
          orderId: order._id,
          reviewerId: refs.buyer._id,
          sellerId: seller._id,
          listingId: listing._id,
          rating: item.review.rating,
          comment: item.review.comment,
          createdAt: reviewedAt,
          updatedAt: reviewedAt,
        };
        await reviewsCollection.insertOne(reviewDoc);
      }
    }
  }
}

async function ensureSellerApplication(refs: SeedAccountRefs) {
  const existing = await sellerApplicationsCollection.findOne({
    userId: refs.applicant._id,
    status: 'pending',
  });
  if (existing) return;
  const appliedAt = daysAgo(1, 3);
  await sellerApplicationsCollection.insertOne({
    _id: new ObjectId(),
    userId: refs.applicant._id,
    businessName: 'Tanvir Sports Zone',
    businessDescription:
      'Sports equipment, cricket gear and fitness accessories from Mirpur, Dhaka. I have been selling locally for three years and want to reach buyers nationwide through Bechedaw.com.',
    nidOrDocument: 'https://placehold.co/600x400/png?text=Demo+NID+Document',
    status: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
    createdAt: appliedAt,
    updatedAt: appliedAt,
  });
}

async function ensureWelcomeNotifications(refs: SeedAccountRefs) {
  const seeds: Array<{ userId: ObjectId; type: 'account' | 'seller_application' | 'order'; title: string; message: string; link: string }> = [
    {
      userId: refs.buyer._id,
      type: 'account',
      title: 'Welcome to Bechedaw.com',
      message: 'Browse verified listings, save favourites to your wishlist and pay securely with Stripe Checkout.',
      link: '/listings',
    },
    {
      userId: refs.seller._id,
      type: 'seller_application',
      title: 'Your seller account is approved',
      message: 'Dhaka Gadget Hub is live. Create listings and manage orders from your seller dashboard.',
      link: '/dashboard/seller',
    },
    {
      userId: refs.admin._id,
      type: 'seller_application',
      title: 'Seller applications awaiting review',
      message: 'Tanvir Ahmed applied to open Tanvir Sports Zone. Review the application from the admin dashboard.',
      link: '/dashboard/admin/seller-applications',
    },
  ];
  for (const seed of seeds) {
    const exists = await notificationsCollection.findOne({ userId: seed.userId, title: seed.title });
    if (!exists) {
      await notificationsCollection.insertOne({
        _id: new ObjectId(),
        ...seed,
        read: false,
        createdAt: daysAgo(1, 2),
      });
    }
  }
}

async function main() {
  await connectToMongoDB();
  console.log('Seeding Bechedaw.com demo data (idempotent)...');

  const createdAccounts: WithId<UserDocument>[] = [];
  for (const account of accounts) {
    createdAccounts.push(await ensureAccount(account));
  }
  const refs: SeedAccountRefs = {
    admin: createdAccounts[0],
    buyer: createdAccounts[1],
    seller: createdAccounts[2],
    sellerBooks: createdAccounts[3],
    sellerStyle: createdAccounts[4],
    pendingSeller: createdAccounts[5],
    applicant: createdAccounts[6],
  };

  const categories = await ensureCategories();
  const listings = await ensureListings(refs, categories);
  await ensureSoldOrdersAndReviews(refs, categories);
  await ensureSellerApplication(refs);
  await ensureWelcomeNotifications(refs);

  const [categoryCount, listingCount, orderCount, reviewCount, userCount] = await Promise.all([
    categoriesCollection.countDocuments({}),
    listingsCollection.countDocuments({ isDeleted: { $ne: true } }),
    ordersCollection.countDocuments({}),
    reviewsCollection.countDocuments({}),
    usersCollection.countDocuments({}),
  ]);

  console.log('Seed complete:');
  console.log(`  Users: ${userCount} (${createdAccounts.length} seeded accounts)`);
  console.log(`  Categories: ${categoryCount}`);
  console.log(`  Listings: ${listingCount} (${listings.size} active/pending seed listings)`);
  console.log(`  Orders: ${orderCount}`);
  console.log(`  Reviews: ${reviewCount}`);
  console.log('');
  console.log('Test accounts (development only):');
  console.log('  Admin:           admin@bechedaw.com / Admin@123');
  console.log('  Buyer:           buyer@bechedaw.com / Buyer@123');
  console.log('  Approved seller: seller@bechedaw.com / Seller@123');
  console.log('  Approved seller: seller.books@bechedaw.com / Seller@123');
  console.log('  Approved seller: seller.style@bechedaw.com / Seller@123');
  console.log('  Pending seller:  pending.seller@bechedaw.com / Seller@123');
  console.log('  Buyer applicant: applicant@bechedaw.com / Buyer@123');
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectFromMongoDB();
    process.exit(process.exitCode ?? 0);
  });
