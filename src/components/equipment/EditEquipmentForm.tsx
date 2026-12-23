import { t } from 'i18next';

import { toDateValue } from '@/lib/dateRanges';
import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { updateByIdOrThrow } from '@/utils/deleteUtils';
import { errorMessage } from '@/lib/errorMessage';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CalendarIcon } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Equipment } from '@/types';
import { cn } from '@/lib/utils';

interface EditEquipmentFormProps {
  equipment: Equipment;
  onSuccess: () => void;
  onCancel: () => void;
}

const equipmentStatusOptions = [
  { value: 'operational', get label() { return t('equipment.operational'); } },
  { value: 'needs maintenance', get label() { return t('equipment.needs_maintenance'); } },
  { value: 'in repair', get label() { return t('equipment.in_repair'); } },
  { value: 'inactive', get label() { return t('equipment.inactive'); } },
];

const equipmentSchema = z.object({
  name: z.string().min(1, { error: () => t('equipment.name_is_required') }),
  equipment_type: z.string().min(1, { error: () => t('equipment.equipment_type_is_required') }),
  manufacturer: z.string().optional(),
  model: z.string().optional(),
  purchase_date: z.date().optional(),
  purchase_price: z.string().optional().refine(
    (v) => !v || v.trim() === '' || (Number.isFinite(Number(v)) && Number(v) >= 0),
    { error: () => t('equipment.enter_a_price_of_zero_or') },
  ),
  status: z.string().min(1, { error: () => t('equipment.status_is_required') }),
  notes: z.string().optional(),
});

type EquipmentFormValues = z.infer<typeof equipmentSchema>;

const EditEquipmentForm: React.FC<EditEquipmentFormProps> = ({ equipment, onSuccess, onCancel }) => {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState<Date | undefined>(
    equipment.purchase_date ? parseISO(equipment.purchase_date) : undefined
  );

  // Convert numeric purchase price to string for the form
  const purchasePriceString = equipment.purchase_price != null ?
    equipment.purchase_price.toString() : '';

  const { register, handleSubmit, formState: { errors }, setValue, control } = useForm<EquipmentFormValues>({
    resolver: zodResolver(equipmentSchema),
    defaultValues: {
      name: equipment.name,
      equipment_type: equipment.equipment_type,
      manufacturer: equipment.manufacturer || '',
      model: equipment.model || '',
      purchase_date: equipment.purchase_date ? parseISO(equipment.purchase_date) : undefined,
      purchase_price: purchasePriceString,
      status: equipment.status,
      notes: equipment.notes || '',
    }
  });

  const onSubmit = async (data: EquipmentFormValues) => {
    setIsSubmitting(true);
    
    try {
      // Convert string purchase price to numeric for storage
      const purchasePrice = data.purchase_price && data.purchase_price.trim() !== '' ?
        Number(data.purchase_price) : null;
      
      await updateByIdOrThrow('equipment', equipment.id, {
          name: data.name,
          equipment_type: data.equipment_type,
          manufacturer: data.manufacturer || null,
          model: data.model || null,
          purchase_date: data.purchase_date ? toDateValue(data.purchase_date) : null,
          purchase_price: purchasePrice,
          status: data.status,
          notes: data.notes || null,
          updated_at: new Date().toISOString(),
        }, t('equipment.this_machine'));

      toast({
        title: t('equipment.equipment_updated'),
        description: t('equipment.the_equipment_has_been_updated_successfully'),
      });
      
      onSuccess();
    } catch (error) {
      console.error('Error updating equipment:', error);
      toast({
        title: t('equipment.error'),
        description: errorMessage(error, t('equipment.failed_to_update_equipment_please_try')),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <DialogContent className="sm:max-w-[550px]">
      <DialogHeader>
        <DialogTitle>{t('equipment.edit_equipment')}</DialogTitle>
      </DialogHeader>
      
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="name">{t('equipment.equipment_name_2')}</Label>
            <Input
              id="name"
              {...register("name")}
              placeholder={t('equipment.enter_equipment_name')}
            />
            {errors.name && (
              <p className="text-sm text-destructive">{errors.name.message}</p>
            )}
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="equipment_type">{t('equipment.type')}</Label>
            <Input
              id="equipment_type"
              {...register("equipment_type")}
              placeholder={t('equipment.tractor_harvester_etc')}
            />
            {errors.equipment_type && (
              <p className="text-sm text-destructive">{errors.equipment_type.message}</p>
            )}
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="manufacturer">{t('equipment.manufacturer')}</Label>
            <Input
              id="manufacturer"
              {...register("manufacturer")}
              placeholder={t('equipment.manufacturer_name')}
            />
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="model">{t('equipment.model')}</Label>
            <Input
              id="model"
              {...register("model")}
              placeholder={t('equipment.model_number_name')}
            />
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="purchase_date">{t('equipment.purchase_date')}</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "w-full justify-start text-start font-normal",
                    !purchaseDate && "text-muted-foreground"
                  )}
                >
                  <CalendarIcon className="me-2 h-4 w-4" />
                  {purchaseDate ? format(purchaseDate, "PPP") : t('equipment.select_date')}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0">
                <Calendar
                  mode="single"
                  selected={purchaseDate}
                  onSelect={(date) => {
                    setPurchaseDate(date);
                    setValue("purchase_date", date as Date);
                  }}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="purchase_price">{t('equipment.purchase_price')}</Label>
            <Input
              id="purchase_price"
              {...register("purchase_price")}
              placeholder="0.00"
              type="number"
              step="0.01"
              min="0"
            />
            {errors.purchase_price && (
              <p className="text-sm text-destructive">{errors.purchase_price.message}</p>
            )}
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="status">{t('equipment.status_2')}</Label>
            <Select 
              defaultValue={equipment.status}
              onValueChange={(value) => setValue("status", value)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t('equipment.select_status')} />
              </SelectTrigger>
              <SelectContent>
                {equipmentStatusOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.status && (
              <p className="text-sm text-destructive">{errors.status.message}</p>
            )}
          </div>
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="notes">{t('equipment.notes')}</Label>
          <Input
            id="notes"
            {...register("notes")}
            placeholder={t('equipment.additional_information_about_this_equipment')}
          />
        </div>
        
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('equipment.cancel')}
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('equipment.saving') : t('equipment.save_changes')}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
};

export default EditEquipmentForm;
