import type { RestoreBoardColumnRequest } from '@kanban/contracts/board';
import { PickType } from '@nestjs/swagger';
import { UpdateBoardColumnDto } from './updateBoardColumn.dto';

export class RestoreBoardColumnDto
  extends PickType(UpdateBoardColumnDto, [
    'columnId',
    'expectedVersion',
  ] as const)
  implements RestoreBoardColumnRequest {}
