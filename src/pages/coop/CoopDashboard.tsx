import { named } from '@/lib/names';
import { t } from 'i18next';

import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import { Loader2, Users, Map as MapIcon, Package, ShoppingCart } from 'lucide-react';
import { CoopStats } from '@/types/coop';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import { categoryColor, foldCategories, TOOLTIP_PROPS } from '@/lib/chartPalette';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toHectares } from '@/lib/yieldAnalytics';
import PageHeader from '@/components/common/PageHeader';

const CoopDashboard = () => {
    const { currentOrganization } = useAuth();
    const [stats, setStats] = useState<CoopStats>({ totalMembers: 0, totalArea: 0, activeBatches: 0, openOrders: 0 });
    const [loading, setLoading] = useState(true);
    // Answers for a workspace the user has since switched away from are dropped,
    // so a slow reply can never show one team's data under another team's name.
    const orgIdRef = useRef(currentOrganization?.id);
    orgIdRef.current = currentOrganization?.id;
    const [cropDistribution, setCropDistribution] = useState<{ name: string, value: number }[]>([]);

    useEffect(() => {
        if (currentOrganization) {
            loadStats();
        } else {
            setLoading(false);
        }
    }, [currentOrganization]);

    const loadStats = async () => {
        if (!currentOrganization) return;
        const orgId = currentOrganization.id;
        setLoading(true);
        try {
            // 1. Members count
            const { count: memberCount } = await supabase
                .from('organization_members')
                .select('*', { count: 'exact', head: true })
                .eq('organization_id', currentOrganization.id);

            // 2. Total Area (Sum of all farms in the org)
            // Note: This requires the 'farms' table to have 'organization_id' populated via previous steps
            const { data: farms } = await supabase
                .from('farms')
                .select('total_area, area_unit')
                .eq('organization_id', currentOrganization.id);

            // Farms may record area in acres, hectares or bigha; normalise to hectares.
            const totalArea = farms?.reduce(
                (sum, farm) => sum + (toHectares(Number(farm.total_area || 0), farm.area_unit || 'acres') ?? 0),
                0,
            ) || 0;

            // 3. Active Batches
            const { count: batchCount } = await supabase
                .from('produce_batches')
                .select('*', { count: 'exact', head: true })
                .eq('organization_id', currentOrganization.id)
                .neq('status', 'shipped');

            // 4. Open Orders
            const { count: orderCount } = await supabase
                .from('bulk_orders')
                .select('*', { count: 'exact', head: true })
                .eq('organization_id', currentOrganization.id)
                .eq('status', 'open')
                // Orders past their deadline no longer take commitments.
                .gt('deadline', new Date().toISOString());

            if (orgIdRef.current !== orgId) return;
            setStats({
                totalMembers: memberCount || 0,
                totalArea: totalArea,
                activeBatches: batchCount || 0,
                openOrders: orderCount || 0
            });

            // Current plantings across all member farms, counted by crop
            const { data: plantings } = await supabase
                .from('field_crops')
                .select('name, crops(name), fields!inner(farms!inner(organization_id))')
                .eq('fields.farms.organization_id', currentOrganization.id)
                .in('status', ['planned', 'planted', 'growing']);

            if (orgIdRef.current !== orgId) return;
            const counts = new Map<string, number>();
            for (const p of plantings || []) {
                const name = (named(p.crops?.name) || p.name) ?? t('coop.other');
                counts.set(name, (counts.get(name) ?? 0) + 1);
            }
            setCropDistribution(
                Array.from(counts, ([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
            );

        } catch (error) {
            console.error('Error loading coop stats:', error);
        } finally {
            if (orgIdRef.current === orgId) setLoading(false);
        }
    };


    if (loading) {
        return <div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin" /></div>;
    }

    return (
        <div className="space-y-6">
            <PageHeader
              title={t('coop.cooperative')}
              description={<>{t('coop.overview_for', { name: currentOrganization?.name })}</>}
              actions={
                <>
                  <Button asChild variant="outline" size="sm">
                      <Link to="/dashboard/coop/orders"><ShoppingCart className="h-4 w-4 me-2" />{t('coop.bulk_orders')}</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                      <Link to="/dashboard/coop/batches"><Package className="h-4 w-4 me-2" />{t('coop.produce_batches')}</Link>
                  </Button>
                </>
              }
            />

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">{t('coop.total_members')}</CardTitle>
                        <Users className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{stats.totalMembers}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">{t('coop.total_acreage')}</CardTitle>
                        <MapIcon className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{t('units.with.hectares', { n: stats.totalArea.toFixed(1) })}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">{t('coop.active_batches')}</CardTitle>
                        <Package className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{stats.activeBatches}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">{t('coop.open_bulk_orders')}</CardTitle>
                        <ShoppingCart className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{stats.openOrders}</div>
                    </CardContent>
                </Card>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card className="col-span-1">
                    <CardHeader>
                        <CardTitle>{t('coop.crop_distribution')}</CardTitle>
                        <CardDescription>{t('coop.active_plantings_across_member_farms')}</CardDescription>
                    </CardHeader>
                    <CardContent className="h-[300px]">
                        {cropDistribution.length === 0 ? (
                            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                                {t('coop.no_active_plantings_on_member_farms')}
                            </div>
                        ) : (
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie
                                    data={foldCategories(cropDistribution, 'value', 'name')}
                                    cx="50%"
                                    cy="50%"
                                    outerRadius={80}
                                    dataKey="value"
                                    label
                                >
                                    {foldCategories(cropDistribution, 'value', 'name').map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={categoryColor(index)} stroke="#FFFFFF" strokeWidth={2} />
                                    ))}
                                </Pie>
                                <Tooltip {...TOOLTIP_PROPS} />
                                <Legend />
                            </PieChart>
                        </ResponsiveContainer>
                        )}
                    </CardContent>
                </Card>

                <Card className="col-span-1">
                    <CardHeader>
                        <CardTitle>{t('coop.recent_activities')}</CardTitle>
                        <CardDescription>{t('coop.latest_updates_from_the_cooperative')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-4">
                            <div className="text-sm text-muted-foreground text-center py-8">
                                {t('coop.no_recent_activities_recorded')}
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
};

export default CoopDashboard;
