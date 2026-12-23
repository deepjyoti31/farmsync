import { t } from 'i18next';

import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { ComplianceStandard } from '@/types/compliance';
import { useNavigate } from 'react-router-dom';
import PageHeader from '@/components/common/PageHeader';

const Compass = () => {
    const [standards, setStandards] = useState<ComplianceStandard[]>([]);
    const [loading, setLoading] = useState(true);
    const [subscriptions, setSubscriptions] = useState<{ id: string; standardName: string; farmName: string }[]>([]);
    const navigate = useNavigate();

    useEffect(() => {
        loadStandards();
    }, []);

    const loadStandards = async () => {
        try {
            const [{ data }, { data: subs }] = await Promise.all([
                supabase.from('compliance_standards').select('*'),
                // Real subscriptions on farms the user can access (RLS).
                supabase
                    .from('farm_subscriptions')
                    .select('id, farm:farms(name), standard:compliance_standards(name)')
                    .eq('status', 'active'),
            ]);
            if (data) setStandards(data as ComplianceStandard[]);
            setSubscriptions(
                (subs ?? []).map((s) => ({
                    id: s.id,
                    standardName: (s.standard as { name?: string } | null)?.name ?? t('compliance.standard'),
                    farmName: (s.farm as { name?: string } | null)?.name ?? t('compliance.farm'),
                })),
            );
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="space-y-6">
            <PageHeader
              eyebrow="Compass"
              title={t('compliance.compliance')}
              description={t('compliance.compliance_engine_audit_readiness')}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* Active Certifications Card */}
                <Card className="col-span-1 border-leaf/25 bg-leaf-tint/60">
                    <CardHeader>
                        <CardTitle>{t('compliance.active_certifications')}</CardTitle>
                        <CardDescription>{t('compliance.standards_you_are_subscribed_to')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-4">
                            {subscriptions.map(sub => (
                                <div key={sub.id} className="flex justify-between items-center gap-2 p-3 bg-background rounded-lg border">
                                    <span className="flex flex-col">
                                        <span className="font-medium">{sub.standardName}</span>
                                        <span className="text-xs text-muted-foreground">{sub.farmName}</span>
                                    </span>
                                    <Badge variant="outline" className="text-leaf border-leaf/30 bg-leaf-tint">{t('compliance.active')}</Badge>
                                </div>
                            ))}
                            {!loading && subscriptions.length === 0 && <p className="text-sm text-muted-foreground">{t('compliance.no_active_subscriptions')}</p>}
                        </div>
                    </CardContent>
                </Card>

                {/* How readiness is measured: no score is shown until a check has actually been run */}
                <Card className="col-span-1 md:col-span-2">
                    <CardHeader>
                        <CardTitle>{t('compliance.check_your_readiness')}</CardTitle>
                        <CardDescription>{t('compliance.compass_checks_your_input_and_water')}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                        <p className="text-muted-foreground">
                            {t('compliance.open_a_standard_below_and_run')}
                        </p>
                        <div className="flex items-start gap-2 rounded-[10px] bg-info-tint p-3 text-[#173E6B] dark:text-info">
                            <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{t('compliance.the_check_compares_the_products_in')}</span>
                        </div>
                    </CardContent>
                </Card>
            </div>

            <h2 className="text-xl font-semibold mt-8">{t('compliance.available_standards')}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {loading ? <div>{t('compliance.loading')}</div> : standards.map(std => (
                    <Card key={std.id} className="hover:border-primary/50 transition-colors cursor-pointer" onClick={() => navigate(`/dashboard/compliance/${std.id}`)}>
                        <CardHeader>
                            <CardTitle className="flex justify-between">
                                {std.name}
                                <Badge variant="secondary">{std.version}</Badge>
                            </CardTitle>
                            <CardDescription>{std.authority}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <p className="text-sm text-muted-foreground line-clamp-2">{std.description}</p>
                            <Button variant="ghost" className="mt-4 p-0 h-auto font-semibold text-primary">{t('compliance.view_rules')}</Button>
                        </CardContent>
                    </Card>
                ))}
            </div>
        </div>
    );
};

export default Compass;
