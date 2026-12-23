import { errorMessage } from '@/lib/errorMessage';
import { named } from '@/lib/names';
import { t } from 'i18next';

import { toDateValue } from '@/lib/dateRanges';
import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { CalendarIcon } from 'lucide-react';
import { format, addDays } from 'date-fns';
import { newRowId, saveRow } from '@/lib/outbox';
import { cropCatalogue, fieldsWithFarm } from '@/lib/referenceData';
import { toastSaved } from '@/lib/saveToast';
import { useFarmScope } from '@/hooks/useFarmScope';
import { toast } from '@/hooks/use-toast';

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
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';

// Define crop types
const cropTypes = ['vegetables', 'fruits', 'cereals', 'flowers'] as const;

const formSchema = z.object({
  cropType: z.enum(cropTypes, {
    error: () => t('crops.please_select_a_crop_type')
  }),
  cropId: z.string().uuid({
    error: () => t('crops.please_select_a_crop')
  }),
  fieldId: z.string().uuid({
    error: () => t('crops.please_select_a_field')
  }),
  plantingDate: z.date({
    error: () => t('crops.planting_date_is_required'),
  }),
  expectedHarvestDate: z.date().optional(),
  status: z.enum(['planned', 'planted', 'growing', 'harvested', 'failed'], {
    error: () => t('crops.please_select_a_status'),
  }),
  notes: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface AddCropFormProps {
  farmId: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

const AddCropForm: React.FC<AddCropFormProps> = ({ farmId, onSuccess, onCancel }) => {
  // State to track the selected crop type
  const [selectedCropType, setSelectedCropType] = useState<string | null>(null);

  // Query to get crop list
  const { data: crops = [] } = useQuery(cropCatalogue);

  // Query to get fields for selected farm
  const scope = useFarmScope();
  const { data: allFields } = useQuery(fieldsWithFarm);
  // Fields of every farm in this workspace, grouped by farm below.
  const fields = useMemo(
    () =>
      (scope.ready ? allFields ?? [] : []).filter((field) => {
        const farm = field.farm as { organization_id?: string | null } | null;
        return !!farm && scope.includes(farm);
      }),
    [allFields, scope],
  );

  // Group fields by farm for display
  const fieldsByFarm = useMemo(() => {
    const groupedFields: Record<string, any> = {};

    fields.forEach((field: any) => {
      const farmName = field.farm?.name || t('crops.unknown_farm');
      const farmId = field.farm?.id || 'unknown';

      if (!groupedFields[farmId]) {
        groupedFields[farmId] = {
          name: farmName,
          fields: []
        };
      }

      groupedFields[farmId].fields.push(field);
    });

    return groupedFields;
  }, [fields]);

  // Filter crops by selected type
  const filteredCrops = useMemo(() => {
    if (!selectedCropType) return [];

    // Filter crops by the crop_type field in the database
    return crops.filter((crop: any) => {
      // If crop_type is set in the database, use it
      if (crop.crop_type) {
        return crop.crop_type === selectedCropType;
      }

      // Fallback mapping for crops without a type set
      const cropTypeMapping: Record<string, string[]> = {
        vegetables: ['Tomato', 'Potato', 'Onion', 'Carrot', 'Cabbage', 'Spinach', 'Broccoli'],
        fruits: ['Apple', 'Banana', 'Orange', 'Mango', 'Grapes', 'Watermelon'],
        cereals: ['Rice', 'Wheat', 'Maize', 'Barley', 'Oats', 'Corn', 'Millet'],
        flowers: ['Rose', 'Sunflower', 'Tulip', 'Lily', 'Marigold', 'Jasmine']
      };

      return cropTypeMapping[selectedCropType as keyof typeof cropTypeMapping]?.includes(crop.name);
    });
  }, [crops, selectedCropType]);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      status: 'planned',
      plantingDate: new Date(),
      notes: '',
    },
  });

  // Watch for changes in cropId and plantingDate to calculate harvest date
  const cropId = useWatch({
    control: form.control,
    name: 'cropId',
  });

  const plantingDate = useWatch({
    control: form.control,
    name: 'plantingDate',
  });

  // Update crop type in form when selected
  useEffect(() => {
    if (selectedCropType) {
      form.setValue('cropType', selectedCropType as any);
    }
  }, [selectedCropType, form]);

  // Calculate expected harvest date based on crop growing duration
  useEffect(() => {
    if (cropId && plantingDate) {
      const selectedCrop = crops.find((crop: any) => crop.id === cropId);

      if (selectedCrop && selectedCrop.growing_duration) {
        const harvestDate = addDays(new Date(plantingDate), selectedCrop.growing_duration);
        form.setValue('expectedHarvestDate', harvestDate);
      }
    }
  }, [cropId, plantingDate, crops, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      // Get the selected crop for reference
      const selectedCrop = crops.find((crop: any) => crop.id === values.cropId);

      const result = await saveRow({
        table: 'field_crops',
        op: 'insert',
        rowId: newRowId(),
        label: selectedCrop?.name || t('crops.crop'),
        values: {
          crop_id: values.cropId,
          field_id: values.fieldId,
          planting_date: toDateValue(values.plantingDate),
          expected_harvest_date: values.expectedHarvestDate
            ? toDateValue(values.expectedHarvestDate)
            : null,
          status: values.status,
          notes: values.notes,
        },
        view: { crop: selectedCrop ?? null, fields: fields.find((f) => f.id === values.fieldId) ?? null },
      });
      if (result.status === 'failed') throw new Error(result.message);

      toastSaved(result, t('crops.crop_added_successfully'), t('crops.has_been_added_to_the_field', { name: selectedCrop?.name || t('crops.crop') }));

      if (onSuccess) onSuccess();
    } catch (error: any) {
      console.error('Error adding crop:', error);
      toast({
        title: t('crops.failed_to_add_crop'),
        description: errorMessage(error, t('crops.an_error_occurred')),
        variant: "destructive",
      });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          control={form.control}
          name="cropType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('crops.crop_category')}</FormLabel>
              <Select
                onValueChange={(value) => {
                  field.onChange(value);
                  setSelectedCropType(value);
                }}
                defaultValue={field.value}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('crops.select_a_crop_category')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="vegetables">{t('crops.vegetables')}</SelectItem>
                  <SelectItem value="fruits">{t('crops.fruits')}</SelectItem>
                  <SelectItem value="cereals">{t('crops.cereals')}</SelectItem>
                  <SelectItem value="flowers">{t('crops.flowers')}</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="cropId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('crops.crop')}</FormLabel>
              <Select
                onValueChange={field.onChange}
                defaultValue={field.value}
                disabled={!selectedCropType}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={selectedCropType ? t('crops.select_a_crop') : t('crops.select_a_category_first')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {filteredCrops.map((crop: any) => (
                    <SelectItem key={crop.id} value={crop.id}>
                      {named(crop.name)} {crop.variety ? `(${crop.variety})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="fieldId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('crops.field')}</FormLabel>
              <Select
                onValueChange={field.onChange}
                defaultValue={field.value}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('crops.select_a_field')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {/* Only show fields from the selected farm */}
                  {fieldsByFarm[farmId] && (
                    <React.Fragment>
                      <SelectItem value={farmId} disabled className="font-semibold text-muted-foreground py-2">
                        {fieldsByFarm[farmId].name}
                      </SelectItem>
                      {fieldsByFarm[farmId].fields.map((fieldItem: any) => (
                        <SelectItem key={fieldItem.id} value={fieldItem.id} className="ps-6">
                          {fieldItem.name} ({fieldItem.area} {named(fieldItem.area_unit)})
                        </SelectItem>
                      ))}
                    </React.Fragment>
                  )}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="plantingDate"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>{t('crops.planting_date')}</FormLabel>
                <Popover>
                  <PopoverTrigger asChild>
                    <FormControl>
                      <Button
                        variant={"outline"}
                        className="ps-3 text-start font-normal"
                      >
                        {field.value ? (
                          format(field.value, "PPP")
                        ) : (
                          <span>{t('crops.pick_a_date')}</span>
                        )}
                        <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
                      </Button>
                    </FormControl>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={field.value}
                      onSelect={field.onChange}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="expectedHarvestDate"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>
                  {t('crops.expected_harvest_date')}
                  {cropId && plantingDate && (
                    <span className="text-xs text-muted-foreground ms-2">
                      {t('crops.auto_calculated')}
                    </span>
                  )}
                </FormLabel>
                <Popover>
                  <PopoverTrigger asChild>
                    <FormControl>
                      <Button
                        variant={"outline"}
                        className="ps-3 text-start font-normal"
                      >
                        {field.value ? (
                          format(field.value, "PPP")
                        ) : (
                          <span>{t('crops.pick_a_date')}</span>
                        )}
                        <CalendarIcon className="ms-auto h-4 w-4 opacity-50" />
                      </Button>
                    </FormControl>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={field.value || undefined}
                      onSelect={field.onChange}
                      initialFocus
                      disabled={(date) => date < form.getValues('plantingDate')}
                    />
                  </PopoverContent>
                </Popover>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="status"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('crops.status')}</FormLabel>
              <Select
                onValueChange={field.onChange}
                defaultValue={field.value}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('crops.select_status')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="planned">{t('crops.planned')}</SelectItem>
                  <SelectItem value="planted">{t('crops.planted')}</SelectItem>
                  <SelectItem value="growing">{t('crops.growing')}</SelectItem>
                  <SelectItem value="harvested">{t('crops.harvested')}</SelectItem>
                  <SelectItem value="failed">{t('crops.failed')}</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="notes"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('crops.notes_optional')}</FormLabel>
              <FormControl>
                <Textarea
                  placeholder={t('crops.add_any_additional_notes_about_this')}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>{t('crops.cancel')}</Button>
          )}
          <Button type="submit">{t('crops.add_crop')}</Button>
        </div>
      </form>
    </Form>
  );
};

export default AddCropForm;
