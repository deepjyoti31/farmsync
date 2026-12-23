import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Search, Store, Leaf, Users } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useFarmScope } from '@/hooks/useFarmScope';
import FarmSelector from '@/components/farms/FarmSelector';
import { Skeleton } from '@/components/ui/skeleton';

// New Components and Types
import ListingCard from '@/components/market/ListingCard';
import SupplierCard from '@/components/market/SupplierCard';
import CreateListingDialog from '@/components/market/CreateListingDialog';
import InquiryDialog from '@/components/market/InquiryDialog';
import { MarketplaceListing, Supplier, MARKET_CATEGORIES } from '@/types/marketplace';
import PageHeader from '@/components/common/PageHeader';
import MandiPrices from '@/components/market/MandiPrices';

const Market = () => {
  const [selectedFarmId, setSelectedFarmId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("prices");

  // States for Listings
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [listingSearch, setListingSearch] = useState("");
  const [selectedListing, setSelectedListing] = useState<MarketplaceListing | null>(null);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<string | null>(null);

  // Fetch Current User
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUser(data.user?.id || null));
  }, []);

  // Fetch Farms (for creating listings)
  const scope = useFarmScope();
  const { data: farms = [] } = useQuery({
    queryKey: ['farms', 'market', scope.key],
    enabled: scope.ready,
    queryFn: async () => {
      const { data, error } = await scope.apply(supabase.from('farms').select('id, name, village, district, state, gps_latitude, gps_longitude'));
      if (error) throw error;
      return data;
    },
  });

  // Crops grown on the selected farm are pinned to the top of the price board.
  const { data: grownCrops = [] } = useQuery({
    queryKey: ['field_crops', selectedFarmId, 'crop-names'],
    enabled: !!selectedFarmId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('field_crops')
        .select('name, crop:crops(name), field:fields!inner(farm_id)')
        .eq('field.farm_id', selectedFarmId!);
      if (error) throw error;
      return Array.from(new Set((data ?? []).map((r) => r.crop?.name || r.name).filter((n): n is string => !!n)));
    },
  });

  // --- MARKETPLACE LISTINGS DATA ---
  const { data: listings = [], isLoading: isListingsLoading, refetch: refetchListings } = useQuery({
    queryKey: ['marketplace_listings'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('marketplace_listings')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as MarketplaceListing[];
    },
    enabled: activeTab === 'buy' || activeTab === 'sell'
  });

  const filteredListings = listings.filter(l => {
    if (categoryFilter !== 'all' && l.category !== categoryFilter) return false;
    if (listingSearch && !l.title.toLowerCase().includes(listingSearch.toLowerCase()) && !l.description?.toLowerCase().includes(listingSearch.toLowerCase())) return false;
    return true;
  });

  const myListings = listings.filter(l => l.seller_id === currentUser);

  // --- SUPPLIERS DATA ---
  const { data: suppliers = [], isLoading: isSuppliersLoading } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      const { data, error } = await supabase.from('suppliers').select('*');
      if (error) throw error;
      return data as Supplier[];
    },
    enabled: activeTab === 'suppliers'
  });

  const handleContact = (listing: MarketplaceListing) => {
    setSelectedListing(listing);
    setInquiryOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('market.market')}
        description={t('market.todays_mandi_prices_produce_listings_and')}
        actions={
          <>
            <FarmSelector selectedFarmId={selectedFarmId} onFarmChange={setSelectedFarmId} />
            <CreateListingDialog farms={farms} onSuccess={() => refetchListings()} trigger={<Button>{t('market.list_produce_for_sale')}</Button>} />
          </>
        }
      />

      <Tabs defaultValue="prices" value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList>
          <TabsTrigger value="prices">{t('market.prices')}</TabsTrigger>
          <TabsTrigger value="buy">{t('market.listings')}</TabsTrigger>
          <TabsTrigger value="sell">{t('market.my_listings')}{myListings.length > 0 && <span className="font-mono text-xs text-muted-foreground">{myListings.length}</span>}</TabsTrigger>
          <TabsTrigger value="suppliers">{t('market.suppliers')}</TabsTrigger>
        </TabsList>

        {/* --- TAB 1: MARKET PRICES --- */}
        <TabsContent value="prices">
          <MandiPrices farmState={farms.find((farm) => farm.id === selectedFarmId)?.state} grownCrops={grownCrops} />
        </TabsContent>

        {/* --- TAB 2: BROWSE LISTINGS --- */}
        <TabsContent value="buy" className="space-y-6">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="relative flex-grow">
              <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                className="ps-10"
                placeholder={t('market.search_listings')}
                value={listingSearch}
                onChange={(e) => setListingSearch(e.target.value)}
              />
            </div>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder={t('market.category')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('market.all_categories')}</SelectItem>
                {MARKET_CATEGORIES.map(c => <SelectItem key={c} value={c}>{named(c)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {isListingsLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-64 w-full rounded-xl" />)}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {filteredListings.length > 0 ? (
                filteredListings.map(listing => (
                  <ListingCard
                    key={listing.id}
                    listing={listing}
                    onContact={handleContact}
                    isOwner={listing.seller_id === currentUser}
                  />
                ))
              ) : (
                <div className="col-span-full py-12 text-center bg-muted/30 rounded-lg">
                  <Leaf className="mx-auto h-12 w-12 text-muted-foreground mb-3" />
                  <h3 className="text-lg font-semibold">{t('market.no_active_listings_found')}</h3>
                  <p className="text-muted-foreground">{t('market.try_adjusting_your_search_or_check')}</p>
                </div>
              )}
            </div>
          )}
        </TabsContent>

        {/* --- TAB 3: MY LISTINGS --- */}
        <TabsContent value="sell" className="space-y-6">
          <div className="flex justify-between items-center bg-muted/50 p-4 rounded-lg">
            <div>
              <h2 className="text-xl font-semibold">{t('market.my_products')}</h2>
              <p className="text-sm text-muted-foreground">{t('market.manage_your_products_and_view_buyer')}</p>
            </div>
            <CreateListingDialog
              farms={farms}
              onSuccess={() => refetchListings()}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {myListings.length > 0 ? (
              myListings.map(listing => (
                <ListingCard
                  key={listing.id}
                  listing={listing}
                  onContact={handleContact}
                  isOwner={true}
                />
              ))
            ) : (
              <div className="col-span-full py-16 text-center border-2 border-dashed rounded-lg">
                <Store className="mx-auto h-12 w-12 text-muted-foreground mb-3" />
                <h3 className="text-lg font-semibold">{t('market.you_havent_listed_anything_yet')}</h3>
                <p className="text-muted-foreground max-w-sm mx-auto mb-4">
                  {t('market.start_selling_your_produce_directly_to')}
                </p>
                <CreateListingDialog
                  farms={farms}
                  onSuccess={() => refetchListings()}
                  trigger={<Button>{t('market.create_first_listing')}</Button>}
                />
              </div>
            )}
          </div>
        </TabsContent>

        {/* --- TAB 4: SUPPLIERS --- */}
        <TabsContent value="suppliers" className="space-y-6">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-semibold">{t('market.verified_suppliers_directory')}</h2>
            </div>
            <p className="text-muted-foreground">{t('market.find_trusted_partners_for_seeds_fertilizers')}</p>
          </div>

          {isSuppliersLoading ? (
            <div className="space-y-4">
              {[1, 2].map(i => <Skeleton key={i} className="h-32 w-full" />)}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {suppliers.map(supplier => (
                <SupplierCard key={supplier.id} supplier={supplier} />
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <InquiryDialog
        open={inquiryOpen}
        onOpenChange={setInquiryOpen}
        listing={selectedListing}
        isOwner={!!selectedListing && selectedListing.seller_id === currentUser}
      />
    </div>
  );
};

export default Market;
