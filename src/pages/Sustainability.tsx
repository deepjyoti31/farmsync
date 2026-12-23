import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePendingRows } from '@/hooks/useOutbox';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import type { RowValues } from '@/lib/outbox';
import { newestFirst } from '@/lib/pendingRows';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Leaf, Droplets, FileText, Download, Loader2 } from 'lucide-react';
import FarmSelector from '@/components/farms/FarmSelector';
import { format, parseISO } from 'date-fns';
import { toast } from '@/hooks/use-toast';
import { downloadBlob, downloadCsv, toCsv } from '@/lib/csv';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { buildComplianceReport } from '@/lib/complianceReport';
import PageHeader from '@/components/common/PageHeader';
import ShowMore, { ROWS_PER_PAGE } from '@/components/common/ShowMore';
import LogEntryDialog, { type LogKind } from '@/components/sustainability/LogEntryDialog';

interface LogRow { fields?: { name: string; farm_id: string } }
type InputRow = Tables<'sustainability_logs'> & { fields: { name: string; farm_id: string } };
type WaterRow = Tables<'water_usage'> & { fields: { name: string; farm_id: string } };
const NO_INPUTS: InputRow[] = [];
const NO_WATER: WaterRow[] = [];
const byLogDate = newestFirst('log_date');
const byUsageDate = newestFirst('usage_date');

const Sustainability = () => {
    const [selectedFarmId, setSelectedFarmId] = useState<string | null>(null);
    const [logKind, setLogKind] = useState<LogKind | null>(null);
    // Rows drawn in each table; the exports always hold every record.
    const [shown, setShown] = useState(ROWS_PER_PAGE);
    const showMore = () => setShown((n) => n + ROWS_PER_PAGE);

    // Fetch Sustainability Logs
    const { data: savedLogs } = useQuery({
        queryKey: ['sustainability_logs', selectedFarmId],
        queryFn: async () => {
            if (!selectedFarmId) return [];
            // Inner join on fields so only this farm's logs are returned.
            // All of them: the exports and the audit report must be complete.
            return fetchAllRows((from, to) =>
                supabase
                    .from('sustainability_logs')
                    .select('*, fields!inner(name, farm_id)', { count: 'exact' })
                    .eq('fields.farm_id', selectedFarmId)
                    .order('log_date', { ascending: false })
                    .order('id')
                    .range(from, to),
            );
        },
        enabled: !!selectedFarmId
    });

    // Fetch Water Usage
    const { data: savedWater } = useQuery({
        queryKey: ['water_usage', selectedFarmId],
        queryFn: async () => {
            if (!selectedFarmId) return [];
            return fetchAllRows((from, to) =>
                supabase
                    .from('water_usage')
                    .select('*, fields!inner(name, farm_id)', { count: 'exact' })
                    .eq('fields.farm_id', selectedFarmId)
                    .order('usage_date', { ascending: false })
                    .order('id')
                    .range(from, to),
            );
        },
        enabled: !!selectedFarmId
    });

    // With the entries still waiting on this device. Undefined until the saved ones have loaded.
    const inputOfFarm = useCallback((row: RowValues) => ((row as LogRow).fields?.farm_id === selectedFarmId ? (row as InputRow) : null), [selectedFarmId]);
    const waterOfFarm = useCallback((row: RowValues) => ((row as LogRow).fields?.farm_id === selectedFarmId ? (row as WaterRow) : null), [selectedFarmId]);
    const allLogs = usePendingRows('sustainability_logs', savedLogs ?? NO_INPUTS, inputOfFarm, byLogDate);
    const allWater = usePendingRows('water_usage', savedWater ?? NO_WATER, waterOfFarm, byUsageDate);
    const logs = savedLogs && allLogs;
    const waterUsage = savedWater && allWater;

    const today = format(new Date(), 'yyyy-MM-dd');

    // An export made before a log has loaded would leave records out without saying so.
    const loaded = (...lists: (unknown[] | undefined)[]) => {
        if (lists.every(Boolean)) return true;
        toast({ title: t('sustainability.still_loading'), description: t('sustainability.the_records_have_not_loaded_yet'), variant: "destructive" });
        return false;
    };

    const handleExportInputs = () => {
        if (!loaded(logs)) return;
        if (!logs?.length) {
            toast({ title: t('sustainability.nothing_to_export'), description: t('sustainability.no_input_logs_recorded_for_this') });
            return;
        }
        downloadCsv(`input-log-${today}.csv`, toCsv(
            ['Date', 'Field', 'Type', 'Product', 'Quantity', 'Unit', 'Method', 'Notes'],
            logs.map((l) => [l.log_date, l.fields?.name, l.type, l.product_name, l.quantity, l.unit, l.method, l.notes]),
        ));
    };

    const handleExportWater = () => {
        if (!loaded(waterUsage)) return;
        if (!waterUsage?.length) {
            toast({ title: t('sustainability.nothing_to_export'), description: t('sustainability.no_water_usage_recorded_for_this') });
            return;
        }
        downloadCsv(`water-usage-${today}.csv`, toCsv(
            ['Date', 'Field', 'Volume', 'Unit', 'Source'],
            waterUsage.map((w) => [w.usage_date, w.fields?.name, w.volume, w.unit, w.source]),
        ));
    };

    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

    // Audit-ready PDF combining both logs. jsPDF is loaded only when needed.
    const handleExportPdf = async () => {
        if (!selectedFarmId || !loaded(logs, waterUsage)) return;
        if (!logs?.length && !waterUsage?.length) {
            toast({ title: t('sustainability.nothing_to_report'), description: t('sustainability.record_inputs_or_water_use_for') });
            return;
        }
        setIsGeneratingPdf(true);
        try {
            const [{ data: farm, error }, { renderComplianceReportPdf }] = await Promise.all([
                supabase.from('farms').select('name, village, district, state, total_area, area_unit').eq('id', selectedFarmId).single(),
                import('@/lib/pdf/complianceReportPdf'),
            ]);
            if (error) throw error;

            const report = buildComplianceReport(
                (logs ?? []).map((l) => ({ ...l, fieldName: l.fields?.name })),
                (waterUsage ?? []).map((w) => ({ ...w, fieldName: w.fields?.name })),
            );
            const slug = farm.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'farm';
            downloadBlob(`${slug}-compliance-report-${today}.pdf`, renderComplianceReportPdf(farm, report));
        } catch (e) {
            toast({ title: t('sustainability.could_not_create_pdf'), description: (e as Error).message, variant: "destructive" });
        } finally {
            setIsGeneratingPdf(false);
        }
    };

    return (
        <div className="space-y-6">
            <PageHeader
              title={t('sustainability.sustainability_compliance')}
              description={t('sustainability.track_farm_inputs_and_resource_usage')}
              actions={
                <>
                  <FarmSelector selectedFarmId={selectedFarmId} onFarmChange={setSelectedFarmId} />
                </>
              }
            />

            {!selectedFarmId ? (
                <Card>
                    <CardContent className="flex items-center justify-center p-12">
                        <p className="text-muted-foreground">{t('sustainability.select_a_farm_to_view_logs')}</p>
                    </CardContent>
                </Card>
            ) : (
                <Tabs defaultValue="inputs" className="space-y-4">
                    <TabsList>
                        <TabsTrigger value="inputs" className="gap-2"><Leaf className="h-4 w-4" /> {t('sustainability.input_logs')}</TabsTrigger>
                        <TabsTrigger value="water" className="gap-2"><Droplets className="h-4 w-4" /> {t('sustainability.water_usage')}</TabsTrigger>
                        <TabsTrigger value="reports" className="gap-2"><FileText className="h-4 w-4" /> {t('sustainability.reports')}</TabsTrigger>
                    </TabsList>

                    <TabsContent value="inputs" className="space-y-4">
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle>{t('sustainability.chemical_fertilizer_log')}</CardTitle>
                                    <CardDescription>{t('sustainability.track_all_inputs_applied_to_your')}</CardDescription>
                                </div>
                                <Button onClick={() => setLogKind('input')}>{t('sustainability.log_input')}</Button>
                            </CardHeader>
                            <CardContent>
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>{t('sustainability.date')}</TableHead>
                                            <TableHead>{t('sustainability.field')}</TableHead>
                                            <TableHead>{t('sustainability.type')}</TableHead>
                                            <TableHead>{t('sustainability.product')}</TableHead>
                                            <TableHead>{t('sustainability.quantity')}</TableHead>
                                            <TableHead>{t('sustainability.method')}</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {logs?.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                                                    {t('sustainability.no_input_logs_found')}
                                                </TableCell>
                                            </TableRow>
                                        ) : logs?.slice(0, shown).map((log) => (
                                            <TableRow key={log.id}>
                                                <TableCell>{format(parseISO(log.log_date), 'dd MMM yyyy')}</TableCell>
                                                <TableCell>{log.fields?.name}</TableCell>
                                                <TableCell className="capitalize">{named(log.type)}</TableCell>
                                                <TableCell>{log.product_name}</TableCell>
                                                <TableCell>{log.quantity} {named(log.unit)}</TableCell>
                                                <TableCell>{log.method}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                                <ShowMore shown={shown} total={logs?.length ?? 0} onShowMore={showMore} className="pt-3" />
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="water" className="space-y-4">
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle>{t('sustainability.water_consumption')}</CardTitle>
                                    <CardDescription>{t('sustainability.track_irrigation_volumes_per_field')}</CardDescription>
                                </div>
                                <Button variant="outline" onClick={() => setLogKind('water')}>{t('sustainability.log_usage')}</Button>
                            </CardHeader>
                            <CardContent>
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>{t('sustainability.date')}</TableHead>
                                            <TableHead>{t('sustainability.field')}</TableHead>
                                            <TableHead>{t('sustainability.source')}</TableHead>
                                            <TableHead>{t('sustainability.volume')}</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {waterUsage?.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                                                    {t('sustainability.no_water_usage_records_found')}
                                                </TableCell>
                                            </TableRow>
                                        ) : waterUsage?.slice(0, shown).map((record) => (
                                            <TableRow key={record.id}>
                                                <TableCell>{format(parseISO(record.usage_date), 'dd MMM yyyy')}</TableCell>
                                                <TableCell>{record.fields?.name}</TableCell>
                                                <TableCell className="capitalize">{named(record.source)}</TableCell>
                                                <TableCell>{record.volume} {named(record.unit)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                                <ShowMore shown={shown} total={waterUsage?.length ?? 0} onShowMore={showMore} className="pt-3" />
                            </CardContent>
                        </Card>
                    </TabsContent>

                    <TabsContent value="reports" className="space-y-4">
                        <Card>
                            <CardHeader>
                                <CardTitle>{t('sustainability.compliance_reports')}</CardTitle>
                                <CardDescription>{t('sustainability.generate_standardized_reports_for_certification_audits')}</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="p-4 border rounded-lg flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center border-primary/30 bg-primary/5">
                                    <div>
                                        <h3 className="font-medium flex items-center gap-2"><FileText className="h-4 w-4" /> {t('sustainability.audit_report_pdf')}</h3>
                                        <p className="text-sm text-muted-foreground">
                                            {t('sustainability.input_and_water_summaries_full_logs')}
                                        </p>
                                    </div>
                                    <Button size="sm" onClick={handleExportPdf} disabled={isGeneratingPdf}>
                                        {isGeneratingPdf ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                                        {t('sustainability.download_pdf')}
                                    </Button>
                                </div>
                                <div className="grid gap-4 md:grid-cols-2">
                                    <div className="p-4 border rounded-lg flex justify-between items-center">
                                        <div>
                                            <h3 className="font-medium">{t('sustainability.organic_certification_log')}</h3>
                                            <p className="text-sm text-muted-foreground">{t('sustainability.complete_input_seed_history')}</p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={handleExportInputs}>
                                            <Download className="h-4 w-4 mr-2" /> {t('sustainability.export_csv')}
                                        </Button>
                                    </div>
                                    <div className="p-4 border rounded-lg flex justify-between items-center">
                                        <div>
                                            <h3 className="font-medium">{t('sustainability.water_usage_report')}</h3>
                                            <p className="text-sm text-muted-foreground">{t('sustainability.aggregated_consumption_data')}</p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={handleExportWater}>
                                            <Download className="h-4 w-4 mr-2" /> {t('sustainability.export_csv')}
                                        </Button>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>
                </Tabs>
            )}
            {selectedFarmId && (
                <LogEntryDialog
                    kind={logKind ?? 'input'}
                    farmId={selectedFarmId}
                    open={logKind !== null}
                    onOpenChange={(o) => !o && setLogKind(null)}
                />
            )}
        </div>
    );
};

export default Sustainability;
