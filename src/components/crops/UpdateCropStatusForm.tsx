import { named } from '@/lib/names';
import { t } from 'i18next';
import { toDateValue } from '@/lib/dateRanges';
import { planCropStatusChange } from '@/lib/cropStatus';
import { newRowId, saveRow } from '@/lib/outbox';
import { toastSaved } from '@/lib/saveToast';
import { errorMessage } from '@/utils/deleteUtils';
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import { HARVEST_UNITS } from '@/lib/yieldAnalytics';

interface UpdateCropStatusFormProps {
  cropId: string;
  currentStatus: string;
  cropName: string;
}

const UpdateCropStatusForm: React.FC<UpdateCropStatusFormProps> = ({
  cropId,
  currentStatus,
  cropName,
}) => {
  const [status, setStatus] = useState<string>(currentStatus);
  const [isUpdating, setIsUpdating] = useState(false);
  const [harvestQuantity, setHarvestQuantity] = useState('');
  const [harvestUnit, setHarvestUnit] = useState<string>('quintal');
  const isHarvesting = status === 'harvested' && currentStatus !== 'harvested';
  const queryClient = useQueryClient();

  const handleStatusChange = (value: string) => {
    setStatus(value);
  };

  const handleSubmit = async () => {
    const plan = planCropStatusChange({
      currentStatus,
      status,
      harvestQuantity,
      harvestUnit,
      today: toDateValue(new Date()),
    });

    if ('reason' in plan) {
      toast(
        plan.reason === 'unchanged'
          ? { title: t('crops.no_changes'), description: t('crops.the_status_is_already_set_to') }
          : {
              title: t('crops.invalid_quantity'),
              description: t('crops.enter_a_harvested_quantity_greater_than'),
              variant: "destructive",
            },
      );
      return;
    }

    try {
      setIsUpdating(true);

      // Taking back a harvest deletes its record, which needs a connection. Done
      // first, so that nothing has changed when it does not get through.
      if (plan.undoHarvest) {
        const { error: undoError } = await supabase.from('harvests').delete().eq('field_crop_id', cropId);
        if (undoError) throw undoError;
        queryClient.invalidateQueries({ queryKey: ['analytics_yield'] });
        queryClient.invalidateQueries({ queryKey: ['finance_hub_summary'] });
      }

      const result = await saveRow({
        table: 'field_crops',
        op: 'update',
        rowId: cropId,
        values: { ...plan.update, updated_at: new Date().toISOString() },
        label: cropName,
      });
      if (result.status === 'failed') throw new Error(result.message);

      // Harvest records feed the yield charts in Analytics.
      if (plan.harvest) {
        const harvest = await saveRow({
          table: 'harvests',
          op: 'insert',
          rowId: newRowId(),
          values: { field_crop_id: cropId, ...plan.harvest },
          label: `${cropName}: ${plan.harvest.quantity} ${named(plan.harvest.unit)}`,
        });
        if (harvest.status === 'failed') throw new Error(harvest.message);
        queryClient.invalidateQueries({ queryKey: ['analytics_yield'] });
      }

      // Invalidate queries to refresh the data
      queryClient.invalidateQueries({ queryKey: ['field_crops'] });
      queryClient.invalidateQueries({ queryKey: ['crop-details', cropId] });

      toastSaved(result, t('crops.status_updated'), t('crops.crop_status_has_been_updated_to', { status }));
    } catch (error) {
      toast({
        title: t('crops.error_updating_status'),
        description: errorMessage(error, t('crops.an_error_occurred_while_updating_the')),
        variant: "destructive",
      });
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-lg font-medium mb-1">{t('crops.update_status')}</h3>
      <div className="flex items-center gap-2">
        <Select value={status} onValueChange={handleStatusChange}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder={t('crops.select_status')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="planned">{t('crops.planned')}</SelectItem>
            <SelectItem value="planted">{t('crops.planted')}</SelectItem>
            <SelectItem value="growing">{t('crops.growing')}</SelectItem>
            <SelectItem value="harvested">{t('crops.harvested')}</SelectItem>
            <SelectItem value="failed">{t('crops.failed')}</SelectItem>
          </SelectContent>
        </Select>
        <Button
          onClick={handleSubmit}
          disabled={isUpdating || status === currentStatus}
        >
          {isUpdating ? (
            <>
              <Loader2 className="me-2 h-4 w-4 animate-spin" />
              {t('crops.updating')}
            </>
          ) : (
            t('crops.update')
          )}
        </Button>
      </div>
      {isHarvesting && (
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            placeholder={t('crops.quantity_harvested')}
            aria-label={t('crops.quantity_harvested')}
            className="w-[180px]"
            value={harvestQuantity}
            onChange={(e) => setHarvestQuantity(e.target.value)}
          />
          <Select value={harvestUnit} onValueChange={setHarvestUnit}>
            <SelectTrigger className="w-[120px]" aria-label={t('crops.harvest_unit')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HARVEST_UNITS.map((unit) => (
                <SelectItem key={unit} value={unit}>{named(unit)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
};

export default UpdateCropStatusForm;
