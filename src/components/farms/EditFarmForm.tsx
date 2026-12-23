import { areaUnitOptions } from '@/lib/fieldOptions';
import { named } from '@/lib/names';
import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, X, Map, ChevronRight, ChevronLeft } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { updateByIdOrThrow } from '@/utils/deleteUtils';
import type { Json } from '@/integrations/supabase/types';
import { toast } from '@/hooks/use-toast';
import { Farm } from '@/types';
import BoundaryMap from '@/components/maps/BoundaryMap';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import * as GeoJSON from 'geojson';
import { calculateArea, formatArea, calculateCenter, formatCoordinates } from '@/utils/mapUtils';

const farmFormSchema = z.object({
  name: z.string().min(2, { error: () => t('farms.farm_name_must_be_at_least') }),
  village: z.string().optional(),
  district: z.string().optional(),
  state: z.string().optional(),
  areaUnit: z.string().default('acres'),
});

type FarmFormData = z.infer<typeof farmFormSchema>;

interface EditFarmFormProps {
  farm: Farm;
  onClose: () => void;
  onSuccess: () => void;
}

const EditFarmForm: React.FC<EditFarmFormProps> = ({ farm, onClose, onSuccess }) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState("details");
  const [boundaries, setBoundaries] = useState<GeoJSON.Polygon | null>(null);
  const [calculatedArea, setCalculatedArea] = useState<number>(0);
  const [centerCoordinates, setCenterCoordinates] = useState<[number, number]>([0, 0]);

  const form = useForm<z.input<typeof farmFormSchema>, unknown, FarmFormData>({
    resolver: zodResolver(farmFormSchema),
    defaultValues: {
      name: farm.name || '',
      village: farm.village || '',
      district: farm.district || '',
      state: farm.state || '',
      areaUnit: farm.area_unit || 'acres',
    },
  });

  // Load existing boundaries when component mounts
  useEffect(() => {
    if (farm.boundaries) {
      const boundaries = farm.boundaries as GeoJSON.Polygon;
      setBoundaries(boundaries);

      // Calculate initial area
      const area = calculateArea(boundaries, form.getValues().areaUnit);
      setCalculatedArea(area);

      // Set initial center coordinates
      if (farm.gps_latitude != null && farm.gps_longitude != null) {
        setCenterCoordinates([farm.gps_latitude, farm.gps_longitude]);
      } else {
        const center = calculateCenter(boundaries);
        setCenterCoordinates(center);
      }
    }
  }, [farm.boundaries, farm.gps_latitude, farm.gps_longitude]);

  const handleBoundariesChange = (newBoundaries: GeoJSON.Polygon | null) => {
    setBoundaries(newBoundaries);

    if (newBoundaries) {
      // Calculate area based on the drawn boundaries
      const area = calculateArea(newBoundaries, form.getValues().areaUnit);
      setCalculatedArea(area);

      // Calculate center coordinates
      const center = calculateCenter(newBoundaries);
      setCenterCoordinates(center);
    } else {
      setCalculatedArea(0);
      setCenterCoordinates([0, 0]);
    }
  };

  // Recalculate area when area unit changes
  useEffect(() => {
    if (boundaries) {
      const area = calculateArea(boundaries, form.getValues().areaUnit);
      setCalculatedArea(area);
    }
  }, [form.watch('areaUnit'), boundaries]);

  const goToNextStep = () => {
    if (activeTab === "details") {
      // Validate the form before proceeding to the next step
      const isValid = form.trigger();
      isValid.then((valid) => {
        if (valid) {
          setActiveTab("boundaries");
        }
      });
    } else if (activeTab === "boundaries") {
      if (!boundaries) {
        toast({
          title: t('farms.boundary_required'),
          description: t('farms.please_mark_the_farm_boundaries_on'),
          variant: 'destructive',
        });
        return;
      }
      setActiveTab("review");
    }
  };

  const goToPreviousStep = () => {
    if (activeTab === "boundaries") {
      setActiveTab("details");
    } else if (activeTab === "review") {
      setActiveTab("boundaries");
    }
  };

  const onSubmit = async (data: FarmFormData) => {
    if (!boundaries) {
      toast({
        title: t('farms.boundary_required'),
        description: t('farms.please_mark_the_farm_boundaries_on_3'),
        variant: 'destructive',
      });
      setActiveTab("boundaries");
      return;
    }

    try {
      setIsSubmitting(true);

      // Use the pre-calculated center coordinates
      const [centerLat, centerLng] = centerCoordinates;

      await updateByIdOrThrow('farms', farm.id, {
          name: data.name,
          village: data.village || null,
          district: data.district || null,
          state: data.state || null,
          total_area: calculatedArea,
          area_unit: data.areaUnit,
          gps_latitude: centerLat,
          gps_longitude: centerLng,
          boundaries: boundaries as unknown as Json,
          updated_at: new Date().toISOString(),
        }, t('farms.this_farm'));

      toast({
        title: t('farms.farm_updated'),
        description: t('farms.the_farm_has_been_updated_successfully', { name: data.name }),
      });

      onSuccess();
    } catch (error: any) {
      toast({
        title: t('farms.error'),
        description: errorMessage(error, t('farms.failed_to_update_the_farm')),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-background p-4 w-full overflow-y-auto">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-xl font-semibold">{t('farms.edit_farm')}</h2>
      </div>

      <Tabs value={activeTab} className="w-full">
        <TabsList className="mb-6 grid h-auto w-full grid-cols-3 [&>button]:h-full [&>button]:whitespace-normal [&>button]:px-2 [&>button]:text-[13px] [&>button]:leading-tight sm:[&>button]:text-sm">
          <TabsTrigger
            value="details"
            onClick={() => setActiveTab("details")}
            disabled={isSubmitting}
          >
            {t('farms.1_farm_details')}
          </TabsTrigger>
          <TabsTrigger
            value="boundaries"
            onClick={() => activeTab === "review" ? setActiveTab("boundaries") : null}
            disabled={isSubmitting || activeTab === "details"}
          >
            {t('farms.2_edit_boundaries')}
          </TabsTrigger>
          <TabsTrigger
            value="review"
            disabled={isSubmitting || activeTab === "details" || activeTab === "boundaries"}
          >
            {t('farms.3_review_submit')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="space-y-3">
          <Form {...form}>
            <div className="space-y-3">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('farms.farm_name')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('farms.farm_name_2')} {...field} disabled={isSubmitting} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="village"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('farms.village')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('farms.village')} {...field} disabled={isSubmitting} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={form.control}
                  name="district"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('farms.district')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('farms.district')} {...field} disabled={isSubmitting} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="state"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('farms.state')}</FormLabel>
                      <FormControl>
                        <Input placeholder={t('farms.state')} {...field} disabled={isSubmitting} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div>
                <FormField
                  control={form.control}
                  name="areaUnit"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('farms.area_unit')}</FormLabel>
                      <Select
                        defaultValue={field.value}
                        onValueChange={field.onChange}
                        disabled={isSubmitting}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('farms.select_unit')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {areaUnitOptions(form.watch('state'), field.value).map((unit) => (
                            <SelectItem key={unit.value} value={unit.value}>{unit.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                      <p className="text-xs text-muted-foreground mt-1">
                        {t('farms.the_farm_area_will_be_calculated')}
                      </p>
                    </FormItem>
                  )}
                />
              </div>

              <div className="flex justify-between pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  disabled={isSubmitting}
                >
                  {t('farms.cancel')}
                </Button>
                <Button
                  type="button"
                  onClick={goToNextStep}
                  disabled={isSubmitting}
                >
                  {t('farms.next_step')}
                  <ChevronRight className="rtl:rotate-180 ms-2 h-4 w-4" />
                </Button>
              </div>
            </div>
          </Form>
        </TabsContent>

        <TabsContent value="boundaries" className="space-y-3">
          <div>
            <h3 className="text-lg font-medium mb-1">{t('farms.edit_farm_boundaries')}</h3>
            <p className="text-muted-foreground text-sm mb-2">
              {boundaries ? (
                t('farms.you_can_edit_the_existing_boundaries')
              ) : (
                <>
                  {t('farms.use_the_polygon_tool')} <span className="inline-block bg-info-tint text-info px-1 rounded">◻</span> {t('farms.in_the_top_left_corner_of')}
                </>
              )}
            </p>

            <BoundaryMap
              onBoundariesChange={handleBoundariesChange}
              existingBoundaries={boundaries}
              initialCenter={farm.gps_latitude != null && farm.gps_longitude != null ?
                [farm.gps_longitude, farm.gps_latitude] : undefined}
              initialZoom={farm.gps_latitude != null && farm.gps_longitude != null ? 14 : 5}
            />
          </div>

          <div className="flex justify-between pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={goToPreviousStep}
              disabled={isSubmitting}
              size="sm"
            >
              <ChevronLeft className="rtl:rotate-180 me-1 h-4 w-4" />
              {t('farms.previous')}
            </Button>
            <Button
              type="button"
              onClick={goToNextStep}
              disabled={isSubmitting || !boundaries}
              size="sm"
            >
              {t('farms.next')}
              <ChevronRight className="rtl:rotate-180 ms-1 h-4 w-4" />
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="review" className="space-y-3">
          <div>
            <h3 className="text-lg font-medium mb-1">{t('farms.review_farm_details')}</h3>
            <p className="text-muted-foreground text-sm mb-2">
              {t('farms.please_review_the_farm_details_and')}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-3">
                <div className="border rounded-lg p-3">
                  <h4 className="font-medium mb-2">{t('farms.farm_information')}</h4>
                  <dl className="grid grid-cols-2 gap-1 text-sm">
                    <dt className="text-muted-foreground font-medium">{t('farms.name')}</dt>
                    <dd className="font-semibold">{form.getValues().name}</dd>

                    <dt className="text-muted-foreground font-medium">{t('farms.village_2')}</dt>
                    <dd>{form.getValues().village || t('farms.not_specified')}</dd>

                    <dt className="text-muted-foreground font-medium">{t('farms.district_2')}</dt>
                    <dd>{form.getValues().district || t('farms.not_specified')}</dd>

                    <dt className="text-muted-foreground font-medium">{t('farms.state_2')}</dt>
                    <dd>{form.getValues().state || t('farms.not_specified')}</dd>
                  </dl>
                </div>

                <div className="border rounded-lg p-3">
                  <h4 className="font-medium mb-2">{t('farms.boundary_information')}</h4>
                  <dl className="grid grid-cols-2 gap-1 text-sm mb-3">
                    <dt className="text-muted-foreground font-medium">{t('farms.calculated_area')}</dt>
                    <dd className="font-semibold">
                      {formatArea(calculatedArea)} {named(form.getValues().areaUnit)}
                    </dd>

                    <dt className="text-muted-foreground font-medium">{t('farms.gps_coordinates')}</dt>
                    <dd>
                      {formatCoordinates(centerCoordinates[0], centerCoordinates[1])}
                    </dd>
                  </dl>

                  <p className="text-muted-foreground text-sm mb-2">
                    {t('farms.these_boundaries_will_be_used_for')}
                  </p>
                  <ul className="list-disc ps-5 space-y-1 text-sm">
                    <li>{t('farms.weather_forecasts_for_your_location')}</li>
                    <li>{t('farms.precision_farming_features')}</li>
                    <li>{t('farms.field_planning_and_management')}</li>
                  </ul>
                </div>
              </div>

              <div>
                <h4 className="font-medium text-sm mb-1">{t('farms.farm_boundaries')}</h4>
                <BoundaryMap
                  existingBoundaries={boundaries}
                  readOnly={true}
                  initialCenter={farm.gps_latitude != null && farm.gps_longitude != null ?
                    [farm.gps_longitude, farm.gps_latitude] : undefined}
                  initialZoom={farm.gps_latitude != null && farm.gps_longitude != null ? 14 : 5}
                />
              </div>
            </div>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <div className="flex justify-between pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={goToPreviousStep}
                  disabled={isSubmitting}
                  size="sm"
                >
                  <ChevronLeft className="rtl:rotate-180 me-1 h-4 w-4" />
                  {t('farms.previous')}
                </Button>
                <Button type="submit" disabled={isSubmitting} size="sm">
                  {isSubmitting ? (
                    <>
                      <Loader2 className="me-1 h-4 w-4 animate-spin" />
                      {t('farms.saving')}
                    </>
                  ) : (
                    t('farms.save_changes')
                  )}
                </Button>
              </div>
            </form>
          </Form>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default EditFarmForm;
