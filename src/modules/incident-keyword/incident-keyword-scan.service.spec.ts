import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IncidentKeywordScanService } from './incident-keyword-scan.service';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { ActionItemService } from '@modules/action-item/action-item.service';

describe('IncidentKeywordScanService', () => {
  let service: IncidentKeywordScanService;
  let systemConfigFind: jest.Mock;
  let patientFindOne: jest.Mock;
  let userFindOne: jest.Mock;
  let createIncidentKeywordAlert: jest.Mock;

  beforeEach(async () => {
    systemConfigFind = jest.fn();
    patientFindOne = jest.fn();
    userFindOne = jest.fn();
    createIncidentKeywordAlert = jest.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IncidentKeywordScanService,
        {
          provide: getRepositoryToken(SystemConfig),
          useValue: { find: systemConfigFind },
        },
        {
          provide: getRepositoryToken(Patient),
          useValue: { findOne: patientFindOne },
        },
        {
          provide: getRepositoryToken(User),
          useValue: { findOne: userFindOne },
        },
        {
          provide: ActionItemService,
          useValue: { createIncidentKeywordAlert },
        },
      ],
    }).compile();

    service = module.get(IncidentKeywordScanService);
  });

  it('creates a keyword incident alert with client/DSP names and excerpts on match', async () => {
    systemConfigFind.mockResolvedValue([{ label: 'fall' }]);
    patientFindOne.mockResolvedValue({
      firstName: 'Jane',
      lastName: 'Doe',
    });
    userFindOne.mockResolvedValue({ firstName: 'John', lastName: 'Smith' });

    await service.scanAndAlert({
      orgId: 'org-1',
      visitId: 'visit-1',
      dspId: 'dsp-1',
      clientId: 'client-1',
      sources: [{ source: 'Shift Notes', text: 'Client had a fall today.' }],
    });

    expect(createIncidentKeywordAlert).toHaveBeenCalledTimes(1);
    const call = createIncidentKeywordAlert.mock.calls[0][0];
    expect(call.title).toBe(
      'We detected a potential incident with Jane Doe and John Smith',
    );
    expect(call.details).toContain('fall');
    expect(call.context.matches).toHaveLength(1);
  });

  it('does not create an alert when notes are clean', async () => {
    systemConfigFind.mockResolvedValue([{ label: 'fall' }]);

    await service.scanAndAlert({
      orgId: 'org-1',
      visitId: 'visit-1',
      dspId: 'dsp-1',
      clientId: 'client-1',
      sources: [{ source: 'Shift Notes', text: 'Everything went well.' }],
    });

    expect(createIncidentKeywordAlert).not.toHaveBeenCalled();
  });

  it('does not query names or create an alert when no keywords are configured', async () => {
    systemConfigFind.mockResolvedValue([]);

    await service.scanAndAlert({
      orgId: 'org-1',
      visitId: 'visit-1',
      dspId: 'dsp-1',
      clientId: 'client-1',
      sources: [{ source: 'Shift Notes', text: 'Client had a fall today.' }],
    });

    expect(createIncidentKeywordAlert).not.toHaveBeenCalled();
    expect(patientFindOne).not.toHaveBeenCalled();
  });
});
