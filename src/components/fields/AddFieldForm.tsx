import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';
import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, X } from 'lucide-react';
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
import { FieldFormData, Farm } from '@/types';
import { supabase } from '@/integrations/supabase/client';
import { useFarmScope } from '@/hooks/useFarmScope';
import { toast } from '@/hooks/use-toast';
import { SOIL_TYPE_OPTIONS, areaUnitOptions, withCurrent } from '@/lib/fieldOptions';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const fieldFormSchema = z.object({
  name: z.string().min(2, { error: () => t('fields.field_name_must_be_at_least') }),
  farmId: z.string().min(1, { error: () => t('fields.please_select_a_farm') }),
  area: z.coerce.number<number>().positive({ error: () => t('fields.area_must_be_a_positive_number') }),
  areaUnit: z.string().default('acres'),
  soilType: z.string().min(2, { error: () => t('fields.soil_type_must_be_at_least') }),
  soilPH: z.coerce.number<number>().min(0, { error: () => t('fields.soil_ph_must_be_at_least') }).max(14, { error: () => t('fields.soil_ph_must_be_at_most') }),
});

interface AddFieldFormProps {
  farmId?: string; // Made optional since we'll select it in the form
  onClose: () => void;
  onSuccess: () => void;
}

const AddFieldForm: React.FC<AddFieldFormProps> = ({ farmId: initialFarmId, onClose, onSuccess }) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedFarm, setSelectedFarm] = useState<Farm | null>(null);
  const queryClient = useQueryClient();

  // Fetch all farms
  const scope = useFarmScope();
  const { data: farms = [], isPending: isLoadingFarms } = useQuery({
    queryKey: ['farms', 'field-form', scope.key],
    enabled: scope.ready,
    queryFn: async () => {
      const { data, error } = await scope.apply(
        supabase.from('farms').select('id, name, village, district, state, area_unit'),
      );

      if (error) throw error;

      return (data || []).map((farm: any): Farm => ({
        id: farm.id,
        name: farm.name,
        location: [farm.village, farm.district, farm.state].filter(Boolean).join(', '),
        areaUnit: farm.area_unit || 'acres',
        user_id: '',
        created_at: '',
        updated_at: ''
      }));
    },
  });

  const form = useForm<z.input<typeof fieldFormSchema>, unknown, z.output<typeof fieldFormSchema>>({
    resolver: zodResolver(fieldFormSchema),
    defaultValues: {
      name: '',
      farmId: initialFarmId || '',
      area: 1,
      areaUnit: 'acres',
      soilType: 'Clay',
      soilPH: 7.0,
    },
  });

  // When initialFarmId changes or when farms are loaded, update the form
  useEffect(() => {
    if (initialFarmId && farms.length > 0) {
      const farm = farms.find(f => f.id === initialFarmId);
      if (farm) {
        form.setValue('farmId', farm.id);
        form.setValue('areaUnit', farm.areaUnit || 'acres');
        setSelectedFarm(farm);
      }
    }
  }, [initialFarmId, farms, form]);

  // When farm selection changes, update the area unit
  const handleFarmChange = (farmId: string) => {
    const farm = farms.find(f => f.id === farmId);
    if (farm) {
      form.setValue('areaUnit', farm.areaUnit || 'acres');
      setSelectedFarm(farm);
    }
  };

  const onSubmit = async (data: z.output<typeof fieldFormSchema>) => {
    try {
      setIsSubmitting(true);

      const { error } = await supabase
        .from('fields')
        .insert({
          farm_id: data.farmId,
          name: data.name,
          area: data.area,
          area_unit: data.areaUnit,
          soil_type: data.soilType,
          soil_ph: data.soilPH,
        });

      if (error) throw error;

      toast({
        title: t('fields.field_added'),
        description: t('fields.the_field_has_been_added_successfully', { name: data.name }),
      });

      // Invalidate queries to refetch the fields list
      queryClient.invalidateQueries({ queryKey: ['fields', data.farmId] });

      onSuccess();
      onClose();
    } catch (error: any) {
      toast({
        title: t('fields.error'),
        description: errorMessage(error, t('fields.failed_to_add_the_field')),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-6">
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('fields.field_name')}</FormLabel>
                <FormControl>
                  <Input placeholder={t('fields.field_name_2')} {...field} disabled={isSubmitting} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="farmId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('fields.farm')}</FormLabel>
                <Select
                  value={field.value}
                  onValueChange={(value) => {
                    field.onChange(value);
                    handleFarmChange(value);
                  }}
                  disabled={isSubmitting || isLoadingFarms}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={isLoadingFarms ? t('fields.loading_farms') : t('fields.select_a_farm')} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {farms.map((farm) => (
                      <SelectItem key={farm.id} value={farm.id}>
                        {farm.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="area"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.area')}</FormLabel>
                  <FormControl>
                    <Input type="number" step="0.01" min="0" {...field} disabled={isSubmitting} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="areaUnit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.unit')}</FormLabel>
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={isSubmitting || !!selectedFarm}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t('fields.select_unit')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {areaUnitOptions(null, field.value).map((u) => (
                        <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedFarm && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {t('fields.unit_is_set_to_match_the')}
                    </p>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="soilType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.soil_type')}</FormLabel>
                  <Select
                    defaultValue={field.value}
                    onValueChange={field.onChange}
                    disabled={isSubmitting}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder={t('fields.select_soil_type')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {SOIL_TYPE_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="soilPH"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.soil_ph')}</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.1"
                      min="0"
                      max="14"
                      {...field}
                      disabled={isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {t('fields.cancel')}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="me-2 h-4 w-4 animate-spin" />
                  {t('fields.saving')}
                </>
              ) : (
                t('fields.add_field')
              )}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
};

export default AddFieldForm;
