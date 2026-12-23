import { named } from '@/lib/names';
import { t } from 'i18next';
import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Farm } from '@/types';
import { Loader2, MapPin, Calendar, Ruler, Map as MapIcon, Plus } from 'lucide-react';
import BoundaryMap from '@/components/maps/BoundaryMap';
import { formatArea, formatCoordinates } from '@/utils/mapUtils';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import AddFieldForm from '@/components/fields/AddFieldForm';
import { fromHectares, toHectares } from '@/lib/yieldAnalytics';

interface FarmDetailsDialogProps {
  farmId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

const FarmDetailsDialog: React.FC<FarmDetailsDialogProps> = ({
  farmId,
  isOpen,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState('details');
  const [isAddFieldOpen, setIsAddFieldOpen] = useState(false);
  const queryClient = useQueryClient();

  // Reset active tab when dialog opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab('details');
      setIsAddFieldOpen(false);
    }
  }, [isOpen]);

  const handleAddFieldSuccess = () => {
    setIsAddFieldOpen(false);
    // Invalidate queries to refresh the fields list
    queryClient.invalidateQueries({ queryKey: ['fields'] });
    if (farmId) {
      queryClient.invalidateQueries({ queryKey: ['farm-fields', farmId] });
    }
  };

  const { data: farm, isLoading } = useQuery({
    queryKey: ['farm-details', farmId],
    queryFn: async () => {
      if (!farmId) return null;

      const { data, error } = await supabase
        .from('farms')
        .select('*')
        .eq('id', farmId)
        .single();

      if (error) throw error;
      return data as unknown as Farm;
    },
    enabled: !!farmId && isOpen,
  });

  // Query to get fields associated with this farm
  const { data: fields = [] } = useQuery({
    queryKey: ['farm-fields', farmId],
    queryFn: async () => {
      if (!farmId) return [];

      const { data, error } = await supabase
        .from('fields')
        .select('id, name, area, area_unit')
        .eq('farm_id', farmId);

      if (error) throw error;
      return data;
    },
    enabled: !!farmId && isOpen,
  });

  // Fields can use different units, so add them up in hectares and show the
  // total in the first field's unit.
  const totalUnit = fields[0]?.area_unit || 'acres';
  const totalHectares = fields.reduce((sum, field) => sum + (toHectares(Number(field.area) || 0, field.area_unit || 'acres') ?? 0), 0);
  const totalFieldsArea = fromHectares(totalHectares, totalUnit) ?? totalHectares;

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        {isLoading || !farm ? (
          <div className="flex items-center justify-center p-8">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">{farm.name}</DialogTitle>
            </DialogHeader>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-4">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="details">{t('farms.overview')}</TabsTrigger>
                <TabsTrigger value="fields">{t('farms.fields')}</TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="mt-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Left column - Farm Information */}
                  <Card className="h-fit">
                    <CardHeader>
                      <CardTitle className="text-lg">{t('farms.farm_information')}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <dl className="space-y-4 text-sm">
                        <div>
                          <dt className="font-medium text-muted-foreground mb-1">{t('farms.location')}</dt>
                          <dd className="flex items-center">
                            <MapPin className="h-4 w-4 me-1 text-muted-foreground" />
                            {[farm.village, farm.district, farm.state].filter(Boolean).join(', ') || t('farms.not_specified')}
                          </dd>
                        </div>

                        <div>
                          <dt className="font-medium text-muted-foreground mb-1">{t('farms.gps_coordinates_2')}</dt>
                          <dd className="flex items-center">
                            <MapPin className="h-4 w-4 me-1 text-muted-foreground" />
                            {farm.gps_latitude != null && farm.gps_longitude != null
                              ? formatCoordinates(farm.gps_latitude, farm.gps_longitude)
                              : t('farms.not_available')}
                          </dd>
                        </div>

                        <div>
                          <dt className="font-medium text-muted-foreground mb-1">{t('farms.total_area')}</dt>
                          <dd className="flex items-center">
                            <Ruler className="h-4 w-4 me-1 text-muted-foreground" />
                            {farm.total_area
                              ? `${formatArea(farm.total_area)} ${named(farm.area_unit || 'acres')}`
                              : t('farms.not_specified')}
                          </dd>
                        </div>

                        <div>
                          <dt className="font-medium text-muted-foreground mb-1">{t('farms.fields')}</dt>
                          <dd className="flex items-center">
                            <MapIcon className="h-4 w-4 me-1 text-muted-foreground" />
                            {t('farms.field_count', { count: fields.length })}
                          </dd>
                        </div>

                        <div>
                          <dt className="font-medium text-muted-foreground mb-1">{t('farms.created')}</dt>
                          <dd className="flex items-center">
                            <Calendar className="h-4 w-4 me-1 text-muted-foreground" />
                            {farm.created_at ? format(new Date(farm.created_at), 'PPP') : t('farms.unknown')}
                          </dd>
                        </div>

                        <div>
                          <dt className="font-medium text-muted-foreground mb-1">{t('farms.last_updated')}</dt>
                          <dd className="flex items-center">
                            <Calendar className="h-4 w-4 me-1 text-muted-foreground" />
                            {farm.updated_at ? format(new Date(farm.updated_at), 'PPP') : t('farms.unknown')}
                          </dd>
                        </div>
                      </dl>
                    </CardContent>
                  </Card>

                  {/* Right column - Map */}
                  <Card className="h-fit">
                    <CardHeader>
                      <CardTitle className="text-lg">{t('farms.farm_boundaries')}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {farm.boundaries ? (
                        <BoundaryMap
                          existingBoundaries={farm.boundaries}
                          readOnly={true}
                          initialCenter={
                            farm.gps_latitude != null && farm.gps_longitude != null
                              ? [farm.gps_longitude, farm.gps_latitude]
                              : undefined
                          }
                          initialZoom={farm.gps_latitude != null && farm.gps_longitude != null ? 14 : 5}
                          onBoundariesChange={() => {}} // No-op since it's read-only
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center p-8 text-center">
                          <MapIcon className="h-12 w-12 text-muted-foreground/40 mb-2" />
                          <p>{t('farms.no_boundaries_have_been_defined_for')}</p>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="fields" className="mt-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle className="text-lg">{t('farms.fields')}</CardTitle>
                    <Button size="sm" onClick={() => setIsAddFieldOpen(true)}>
                      <Plus className="h-4 w-4 me-1" /> {t('farms.add_field')}
                    </Button>
                  </CardHeader>
                  <CardContent>
                    {fields.length === 0 ? (
                      <div className="text-center py-8">
                        <p className="mb-4">{t('farms.no_fields_have_been_added_to')}</p>
                        <Button onClick={() => setIsAddFieldOpen(true)}>
                          <Plus className="h-4 w-4 me-1" /> {t('farms.add_your_first_field')}
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse">
                            <thead>
                              <tr className="border-b">
                                <th className="text-start py-2 px-4">{t('farms.name_2')}</th>
                                <th className="text-start py-2 px-4">{t('farms.area')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {fields.map((field) => (
                                <tr key={field.id} className="border-b">
                                  <td className="py-2 px-4">{field.name}</td>
                                  <td className="py-2 px-4">
                                    {field.area} {named(field.area_unit || 'acres')}
                                  </td>
                                </tr>
                              ))}
                              <tr className="font-medium">
                                <td className="py-2 px-4">{t('farms.total')}</td>
                                <td className="py-2 px-4">
                                  {formatArea(totalFieldsArea)} {totalUnit}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </DialogContent>

      {/* Add Field Dialog */}
      {farmId && (
        <Dialog open={isAddFieldOpen} onOpenChange={setIsAddFieldOpen}>
          <DialogContent className="p-0 max-w-md">
            <DialogHeader className="p-6 pb-2">
              <DialogTitle>{t('farms.add_new_field')}</DialogTitle>
            </DialogHeader>
            <AddFieldForm
              farmId={farmId}
              onSuccess={handleAddFieldSuccess}
              onClose={() => setIsAddFieldOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
};

export default FarmDetailsDialog;
