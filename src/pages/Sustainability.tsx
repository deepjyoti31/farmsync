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
        toast({ title: "Still loading", description: "The records have not loaded yet. Try again in a moment.", variant: "destructive" });
        return false;
    };

    const handleExportInputs = () => {
        if (!loaded(logs)) return;
        if (!logs?.length) {
            toast({ title: "Nothing to export", description: "No input logs recorded for this farm yet." });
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
            toast({ title: "Nothing to export", description: "No water usage recorded for this farm yet." });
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
            toast({ title: "Nothing to report", description: "Record inputs or water use for this farm first." });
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
            toast({ title: "Could not create PDF", description: (e as Error).message, variant: "destructive" });
        } finally {
            setIsGeneratingPdf(false);
        }
    };

    return (
        <div className="space-y-6">
            <PageHeader
              title="Sustainability & Compliance"
              description="Track farm inputs and resource usage for certification."
              actions={
                <>
                  <FarmSelector selectedFarmId={selectedFarmId} onFarmChange={setSelectedFarmId} />
                </>
              }
            />

            {!selectedFarmId ? (
                <Card>
                    <CardContent className="flex items-center justify-center p-12">
                        <p className="text-muted-foreground">Select a farm to view logs.</p>
                    </CardContent>
                </Card>
            ) : (
                <Tabs defaultValue="inputs" className="space-y-4">
                    <TabsList>
                        <TabsTrigger value="inputs" className="gap-2"><Leaf className="h-4 w-4" /> Input Logs</TabsTrigger>
                        <TabsTrigger value="water" className="gap-2"><Droplets className="h-4 w-4" /> Water Usage</TabsTrigger>
                        <TabsTrigger value="reports" className="gap-2"><FileText className="h-4 w-4" /> Reports</TabsTrigger>
                    </TabsList>

                    <TabsContent value="inputs" className="space-y-4">
                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle>Chemical & Fertilizer Log</CardTitle>
                                    <CardDescription>Track all inputs applied to your fields.</CardDescription>
                                </div>
                                <Button onClick={() => setLogKind('input')}>Log Input</Button>
                            </CardHeader>
                            <CardContent>
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Field</TableHead>
                                            <TableHead>Type</TableHead>
                                            <TableHead>Product</TableHead>
                                            <TableHead>Quantity</TableHead>
                                            <TableHead>Method</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {logs?.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                                                    No input logs found.
                                                </TableCell>
                                            </TableRow>
                                        ) : logs?.slice(0, shown).map((log) => (
                                            <TableRow key={log.id}>
                                                <TableCell>{format(parseISO(log.log_date), 'dd MMM yyyy')}</TableCell>
                                                <TableCell>{log.fields?.name}</TableCell>
                                                <TableCell className="capitalize">{log.type}</TableCell>
                                                <TableCell>{log.product_name}</TableCell>
                                                <TableCell>{log.quantity} {log.unit}</TableCell>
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
                                    <CardTitle>Water Consumption</CardTitle>
                                    <CardDescription>Track irrigation volumes per field.</CardDescription>
                                </div>
                                <Button variant="outline" onClick={() => setLogKind('water')}>Log Usage</Button>
                            </CardHeader>
                            <CardContent>
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Field</TableHead>
                                            <TableHead>Source</TableHead>
                                            <TableHead>Volume</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {waterUsage?.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                                                    No water usage records found.
                                                </TableCell>
                                            </TableRow>
                                        ) : waterUsage?.slice(0, shown).map((record) => (
                                            <TableRow key={record.id}>
                                                <TableCell>{format(parseISO(record.usage_date), 'dd MMM yyyy')}</TableCell>
                                                <TableCell>{record.fields?.name}</TableCell>
                                                <TableCell className="capitalize">{record.source}</TableCell>
                                                <TableCell>{record.volume} {record.unit}</TableCell>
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
                                <CardTitle>Compliance Reports</CardTitle>
                                <CardDescription>Generate standardized reports for certification audits.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="p-4 border rounded-lg flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center border-primary/30 bg-primary/5">
                                    <div>
                                        <h3 className="font-medium flex items-center gap-2"><FileText className="h-4 w-4" /> Audit Report (PDF)</h3>
                                        <p className="text-sm text-muted-foreground">
                                            Input and water summaries, full logs and a signed declaration, ready to print for an inspector.
                                        </p>
                                    </div>
                                    <Button size="sm" onClick={handleExportPdf} disabled={isGeneratingPdf}>
                                        {isGeneratingPdf ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
                                        Download PDF
                                    </Button>
                                </div>
                                <div className="grid gap-4 md:grid-cols-2">
                                    <div className="p-4 border rounded-lg flex justify-between items-center">
                                        <div>
                                            <h3 className="font-medium">Organic Certification Log</h3>
                                            <p className="text-sm text-muted-foreground">Complete Input & Seed history</p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={handleExportInputs}>
                                            <Download className="h-4 w-4 mr-2" /> Export CSV
                                        </Button>
                                    </div>
                                    <div className="p-4 border rounded-lg flex justify-between items-center">
                                        <div>
                                            <h3 className="font-medium">Water Usage Report</h3>
                                            <p className="text-sm text-muted-foreground">Aggregated consumption data</p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={handleExportWater}>
                                            <Download className="h-4 w-4 mr-2" /> Export CSV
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
