import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, subDays } from 'date-fns';
import { t } from 'i18next';
import { Loader2, Search, Star } from 'lucide-react';
import PriceBoard from '@/components/market/PriceBoard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { mandiStateFor, useMandiBoard, useMandiStates } from '@/hooks/useMandiPrices';
import { supabase } from '@/integrations/supabase/client';
import { formatMoney } from '@/lib/dashboard';
import { toDateValue } from '@/lib/dateRanges';
import { ALL_COMMODITIES, ALL_STATES, boardRows, filterBoard, filterMarketPrices, priceBoard, toMarketPrice, type MarketPrice } from '@/lib/marketPrices';
import { named } from '@/lib/names';

/** Shown only while no prices were ever loaded into this installation, and labelled as sample data. */
const SAMPLE_MARKET_PRICES: MarketPrice[] = [
  { commodity: 'Onion', variety: 'Red', market: 'Lasalgaon', state: 'Maharashtra', district: 'Nashik', min_price: 1200, max_price: 1800, modal_price: 1500, date: '2025-12-18' },
  { commodity: 'Potato', variety: 'Local', market: 'Indore', state: 'Madhya Pradesh', district: 'Indore', min_price: 800, max_price: 1100, modal_price: 950, date: '2025-12-18' },
  { commodity: 'Tomato', variety: 'Hybrid', market: 'Kolar', state: 'Karnataka', district: 'Kolar', min_price: 1500, max_price: 2200, modal_price: 1800, date: '2025-12-18' },
  { commodity: 'Wheat', variety: 'Lokwan', market: 'Khanna', state: 'Punjab', district: 'Ludhiana', min_price: 2100, max_price: 2300, modal_price: 2200, date: '2025-12-18' },
];

/** Rows of single markets loaded at a time. A state has more than a thousand a day. */
const MARKET_ROWS = 200;

/** A value that follows another once it has stood still for a moment, so not every letter typed asks the server. */
const useSettled = (value: string, ms = 400) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
};

/** Mandi prices of a state: one line per crop, and below them single markets. */
const MandiPrices = ({ farmState, grownCrops }: { farmState: string | null | undefined; grownCrops: string[] }) => {
  const [search, setSearch] = useState('');
  const [commodity, setCommodity] = useState(ALL_COMMODITIES);
  const [chosen, setChosen] = useState<string | null>(null);

  const { data: states = [], isPending: loadingStates } = useMandiStates();
  const start = mandiStateFor(farmState, states);
  const state = chosen === null ? start.state : chosen === ALL_STATES ? null : chosen;
  const { data: source = [], isPending: loadingBoard } = useMandiBoard(state, !loadingStates);
  const loading = loadingStates || loadingBoard;

  // No state has prices, and there are none without a state either: nothing was ever loaded.
  const isSample = !loading && state === null && source.length === 0;
  const all = isSample ? priceBoard(SAMPLE_MARKET_PRICES, grownCrops) : boardRows(source, grownCrops);
  const board = filterBoard(all, { search, commodity });

  const settled = useSettled(search.trim());
  const { data: rows = [], isFetching } = useQuery({
    queryKey: ['mandi', 'markets', state, commodity, settled],
    enabled: !loading && !isSample,
    queryFn: async () => {
      let query = supabase
        .from('market_data')
        .select('*')
        .gte('price_date', toDateValue(subDays(new Date(), 14)))
        .order('price_date', { ascending: false })
        .order('market_location')
        .limit(MARKET_ROWS);
      if (state) query = query.eq('state', state);
      if (commodity !== ALL_COMMODITIES) query = query.eq('crop_name', commodity);
      // These have a meaning in the filter, and none in the name of a market.
      const wanted = settled.replace(/[,()"\\%*]/g, ' ').trim();
      if (wanted) {
        // A crop may be typed in the language of the app, which the database does not know.
        const crops = filterBoard(all, { search: wanted }).map((row) => `"${row.commodity.replace(/"/g, '')}"`);
        query = query.or([`market_location.ilike.%${wanted}%`, `district.ilike.%${wanted}%`, ...(crops.length > 0 ? [`crop_name.in.(${crops.join(',')})`] : [])].join(','));
      }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
  });

  // Newest first, so the first row for a crop in a market is its latest.
  const markets = isSample ? filterMarketPrices(SAMPLE_MARKET_PRICES, { search, commodity }) : rows.map(toMarketPrice);
  const seen = new Set<string>();
  const latest = markets.filter((item) => {
    const key = [item.commodity, item.variety, item.market, item.district].join('|');
    return !seen.has(key) && seen.add(key);
  });

  if (loading) return <div className="flex justify-center p-12"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row">
        <div className="relative flex-grow">
          <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            className="ps-10"
            aria-label={t('market.search_by_crop_or_market')}
            placeholder={t('market.search_by_crop_or_market')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <Select value={commodity} onValueChange={setCommodity}>
            <SelectTrigger className="w-[150px] flex-1" aria-label={t('market.commodity')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_COMMODITIES}>{t('market.all_commodities')}</SelectItem>
              {all.map((row) => <SelectItem key={row.commodity} value={row.commodity}>{named(row.commodity)}</SelectItem>)}
            </SelectContent>
          </Select>
          {states.length > 0 && (
            <Select
              value={state ?? ALL_STATES}
              onValueChange={(value) => {
                setChosen(value);
                setCommodity(ALL_COMMODITIES);
              }}
            >
              <SelectTrigger className="w-[150px] flex-1" aria-label={t('market.state')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_STATES}>{t('market.all_states')}</SelectItem>
                {states.map((name) => <SelectItem key={name} value={name}>{named(name)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {chosen === null && start.missing && !isSample && (
        <p className="rounded-xl bg-info-tint p-3 text-sm">{t('market.none_from_state', { state: named(start.missing) })}</p>
      )}

      <section aria-labelledby="board-h" className="surface overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-2 pt-5">
          <h2 id="board-h" className="text-xl font-bold">{t('market.price_board')}</h2>
          {isSample && <Badge variant="warning">{t('market.sample_data')}</Badge>}
          <span className="text-sm text-muted-foreground">{t('market.per_quintal_averaged_across_markets')}</span>
          {all.some((row) => row.pinned) && (
            <span className="ms-auto inline-flex items-center gap-1.5 text-[13px] text-[#34453A] dark:text-muted-foreground">
              <Star className="h-3.5 w-3.5 fill-harvest text-[#B26B00]" aria-hidden="true" /> {t('market.crops_you_grow_come_first')}
            </span>
          )}
        </div>
        {board.length > 0 ? <PriceBoard rows={board} /> : <p className="px-5 pb-6 text-muted-foreground">{t('market.no_prices_match')}</p>}
        {!isSample && <p className="border-t border-muted px-5 py-3 text-[13px] text-muted-foreground">{t('market.source')}</p>}
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {t('market.every_market')}
            {isSample && <Badge variant="warning">{t('market.sample_data')}</Badge>}
            {isFetching && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </CardTitle>
          <CardDescription>
            {rows.length === MARKET_ROWS ? t('market.first_markets', { count: MARKET_ROWS }) : t('market.each_markets_latest_prices_newest_first')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('market.commodity')}</TableHead>
                <TableHead>{t('market.market')}</TableHead>
                <TableHead>{t('market.location')}</TableHead>
                <TableHead>{t('market.min_max')}</TableHead>
                <TableHead>{t('market.modal_price')}</TableHead>
                <TableHead>{t('market.date')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {latest.map((item) => (
                <TableRow key={[item.commodity, item.variety, item.market, item.district].join('|')}>
                  <TableCell className="font-medium">
                    {named(item.commodity)}
                    {item.variety && <span className="text-xs text-muted-foreground"> ({item.variety})</span>}
                  </TableCell>
                  <TableCell>{item.market}</TableCell>
                  <TableCell>{[item.district, named(item.state)].filter(Boolean).join(', ')}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[13px]">
                    {t('market.to', { minprice: formatMoney(item.min_price), maxprice: formatMoney(item.max_price) })}
                  </TableCell>
                  <TableCell className="font-mono font-medium">{formatMoney(item.modal_price)}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[13px]">{format(parseISO(item.date), 'd MMM')}</TableCell>
                </TableRow>
              ))}
              {latest.length === 0 && !isFetching && (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{t('market.no_market_data_found')}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
};

export default MandiPrices;
