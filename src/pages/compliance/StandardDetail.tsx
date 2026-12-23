import { named } from '@/lib/names';
import { t } from 'i18next';

import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, PlayCircle, AlertCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { ComplianceStandard, ComplianceRule } from '@/types/compliance';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { runAudit, type RuleResult } from '@/lib/complianceEngine';
import { toast } from '@/hooks/use-toast';
import PageHeader from '@/components/common/PageHeader';
import FarmSelector from '@/components/farms/FarmSelector';

const StandardDetail = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const [standard, setStandard] = useState<ComplianceStandard | null>(null);
    const [rules, setRules] = useState<ComplianceRule[]>([]);
    const [loading, setLoading] = useState(true);
    const [isAuditing, setIsAuditing] = useState(false);
    const [results, setResults] = useState<Record<string, RuleResult>>({});
    const [farmId, setFarmId] = useState<string | null>(null);

    // Results belong to one farm; clear them when another farm is chosen.
    useEffect(() => setResults({}), [farmId]);

    useEffect(() => {
        if (id) loadData();
    }, [id]);

    const loadData = async () => {
        try {
            const { data: std } = await supabase.from('compliance_standards').select('*').eq('id', id).single();
            const { data: rls } = await supabase.from('compliance_rules').select('*').eq('standard_id', id);

            if (std) setStandard(std as ComplianceStandard);
            if (rls) setRules(rls as ComplianceRule[]);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    // Check every rule against the products recorded in the selected farm's input log.
    // Without the farm filter, one farm's inputs would fail another farm's audit.
    const handleRunAudit = async () => {
        if (!farmId) return;
        setIsAuditing(true);
        try {
            // The whole log: a banned product in a part that was not read would pass the audit.
            const logs = await fetchAllRows((from, to) =>
                supabase
                    .from('sustainability_logs')
                    .select('product_name, fields!inner(farm_id)', { count: 'exact' })
                    .eq('fields.farm_id', farmId)
                    .order('id')
                    .range(from, to),
            );

            const audit = runAudit(rules, logs.map((l) => l.product_name));
            setResults(Object.fromEntries(audit.map((r) => [r.ruleId, r])));

            const failed = audit.filter((r) => r.status === 'fail').length;
            const manual = audit.filter((r) => r.status === 'manual').length;
            toast({
                title: failed > 0 ? t('compliance.rules_failed', { count: failed }) : t('compliance.audit_complete'),
                description: t('compliance.passed_failed_need_manual_review', { audit: audit.length - failed - manual, failed, manual }),
                variant: failed > 0 ? "destructive" : "default",
            });
        } catch (e) {
            console.error(e);
            toast({ title: t('compliance.audit_failed'), description: t('compliance.could_not_read_input_logs'), variant: "destructive" });
        } finally {
            setIsAuditing(false);
        }
    };

    if (loading) return <div className="p-8">{t('compliance.loading')}</div>;
    if (!standard) return <div className="p-8">{t('compliance.standard_not_found')}</div>;

    return (
        <div className="space-y-6">
            <Button variant="ghost" onClick={() => navigate('/dashboard/compliance')} className="mb-4">
                <ArrowLeft className="rtl:rotate-180 h-4 w-4 me-2" /> {t('compliance.back_to_compass')}
            </Button>

            <PageHeader
                eyebrow={[standard.version, standard.authority].filter(Boolean).join(' · ')}
                title={standard.name}
                description={standard.description}
                actions={
                    <>
                    <FarmSelector selectedFarmId={farmId} onFarmChange={setFarmId} />
                    <Button onClick={handleRunAudit} size="lg" disabled={isAuditing || rules.length === 0 || !farmId}>
                        <PlayCircle className="h-5 w-5" />
                        {isAuditing ? t('compliance.checking') : t('compliance.run_compliance_check')}
                    </Button>
                    </>
                }
            />

            <div className="grid gap-4 mt-8">
                <h2 className="text-xl font-semibold">{t('compliance.rules_criteria')}</h2>
                {rules.map(rule => (
                    <Card key={rule.id}>
                        <CardHeader className="py-4">
                            <div className="flex justify-between items-center">
                                <CardTitle className="text-base font-medium flex items-center gap-2">
                                    {rule.category}: {rule.rule_description}
                                </CardTitle>
                                <Badge variant={rule.severity === 'critical' ? 'destructive' : 'secondary'}>
                                    {named(rule.severity)}
                                </Badge>
                            </div>
                        </CardHeader>
                        <CardContent className="pb-4 space-y-2">
                            <div className="text-xs font-mono bg-muted p-2 rounded">
                                {t('compliance.logic', { validationlogic: JSON.stringify(rule.validation_logic) })}
                            </div>
                            {results[rule.id] && (
                                <div className="flex items-center gap-2 text-sm">
                                    <Badge variant={results[rule.id].status === 'fail' ? 'destructive' : results[rule.id].status === 'pass' ? 'default' : 'outline'}>
                                        {results[rule.id].status === 'manual' ? t('compliance.manual_review') : results[rule.id].status}
                                    </Badge>
                                    <span className="text-muted-foreground">{results[rule.id].detail}</span>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                ))}
            </div>
        </div>
    );
};

export default StandardDetail;
